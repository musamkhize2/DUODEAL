import { randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { getDb } from "./db";
import { dealRequests, groupBuyEvents, groupBuyMembers, groupBuys, negotiationEvents, quotationAcceptances, quotationVersions, quotations, userNotifications, users } from "../drizzle/schema";
import { ENVIRONMENTS } from "../scripts/staging/env.mjs";

const isolated = process.env.MANUS_WEBDEV_TEST_ACTIVE === "1";
const enabled = (isolated || process.env.DUODEAL_DATABASE_ENV === "staging")
  && process.env.DATABASE_URL?.length > 0;

describe.skipIf(!enabled)("isolated/staging integration: idempotency", () => {
  let userId: number;
  let user: typeof users.$inferSelect;
  let requestId: number | undefined;
  const additionalRequestIds: number[] = [];
  let idempotencyKey: string;
  let groupId: number | undefined;
  const additionalGroupIds: number[] = [];
  let participantIds: number[] = [];

  beforeAll(async () => {
    const connection = await mysql.createConnection(process.env.DATABASE_URL!);
    try {
      const [[identity]] = await connection.query("SELECT DATABASE() AS databaseName, CURRENT_USER() AS authenticatedUser");
      if (!isolated) {
        const expected = ENVIRONMENTS.staging;
        if (identity.databaseName !== expected.database || !String(identity.authenticatedUser).includes(expected.user)) {
          throw new Error("Refusing integration test: database identity is not the restricted DUODEAL staging identity.");
        }
      } else if (!String(process.env.DATABASE_URL).includes("127.0.0.1")) {
        throw new Error("Refusing isolated integration test: runner did not inject a loopback-only database URL.");
      }
    } finally {
      await connection.end();
    }

    const db = await getDb();
    if (!db) throw new Error("Integration database is unavailable.");
    const openId = `duodeal-idempotency-${randomUUID()}`;
    const [inserted] = await db.insert(users).values({ openId, name: "Idempotency Integration Buyer" });
    userId = Number(inserted.insertId);
    const [created] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!created) throw new Error("Could not load staging integration buyer fixture.");
    user = created;
    idempotencyKey = `req-${randomUUID()}`;
  });

  afterAll(async () => {
    const db = await getDb();
    if (!db || !userId) return;
    if (requestId) {
      await db.delete(quotationAcceptances).where(eq(quotationAcceptances.dealRequestId, requestId));
      await db.delete(dealRequests).where(eq(dealRequests.id, requestId));
    }
    for (const id of additionalRequestIds) {
      await db.delete(quotationAcceptances).where(eq(quotationAcceptances.dealRequestId, id));
      await db.delete(dealRequests).where(eq(dealRequests.id, id));
    }
    if (groupId) await db.delete(groupBuys).where(eq(groupBuys.id, groupId));
    for (const id of additionalGroupIds) await db.delete(groupBuys).where(eq(groupBuys.id, id));
    if (participantIds.length) await db.delete(users).where((await import("drizzle-orm")).inArray(users.id, participantIds));
    await db.delete(users).where(eq(users.id, userId));
  });

  it("returns the original cached response and persists only one request on retry", async () => {
    const db = await getDb();
    if (!db) throw new Error("Integration database is unavailable.");
    const caller = appRouter.createCaller({ req: {} as never, res: {} as never, user });
    const input = {
      title: "Idempotency integration test request",
      description: "Disposable staging-only test fixture",
      category: "Other" as const,
      quantity: 2,
      currency: "ZAR",
      countryCode: "ZA",
      city: "Johannesburg",
      deliveryRequirements: "Integration test only",
      visibility: "private" as const,
      matchedSupplierIds: [],
      idempotencyKey,
    };

    const first = await caller.deal.requests.create(input);
    requestId = first.requestId;
    const retry = await caller.deal.requests.create(input);
    const rows = await db.select({ id: dealRequests.id }).from(dealRequests)
      .where(and(eq(dealRequests.buyerUserId, userId), eq(dealRequests.idempotencyKey, idempotencyKey)));

    expect(first).toMatchObject({ success: true, replayed: false });
    expect(retry).toEqual({ success: true, requestId: first.requestId, replayed: true });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(first.requestId);
  });

  it("rolls back failed acceptance and permits only one concurrent buyer acceptance", async () => {
    const db = await getDb();
    if (!db) throw new Error("Integration database is unavailable.");
    const buyer = appRouter.createCaller({ req: {} as never, res: {} as never, user });
    const sellerIds: number[] = [];
    for (const label of ["A", "B"]) {
      const [inserted] = await db.insert(users).values({
        openId: `duodeal-quote-seller-${label}-${randomUUID()}`, name: `Quotation Integration Seller ${label}`,
      });
      const sellerId = Number(inserted.insertId);
      sellerIds.push(sellerId);
      participantIds.push(sellerId);
    }
    const [sellerA] = await db.select().from(users).where(eq(users.id, sellerIds[0])).limit(1);
    const [sellerB] = await db.select().from(users).where(eq(users.id, sellerIds[1])).limit(1);
    if (!sellerA || !sellerB) throw new Error("Could not load quotation integration sellers.");
    const sellerACaller = appRouter.createCaller({ req: {} as never, res: {} as never, user: sellerA });
    const sellerBCaller = appRouter.createCaller({ req: {} as never, res: {} as never, user: sellerB });

    const createdRequest = await buyer.deal.requests.create({
      title: "Quotation acceptance integration test", description: "Disposable test request", category: "Other",
      quantity: 2, targetPrice: 90, maximumPrice: 120, currency: "USD", countryCode: "US", city: "Test City",
      deliveryRequirements: "Isolated test only", allowsGroupPurchase: false, visibility: "public", matchedSupplierIds: [],
      idempotencyKey: `quote-request-${randomUUID()}`,
    });
    additionalRequestIds.push(createdRequest.requestId);

    const sellerVisibleRequests = await sellerACaller.deal.requests.openForSellers();
    const visibleRequest = sellerVisibleRequests.find(row => row.id === createdRequest.requestId);
    expect(visibleRequest).toBeDefined();
    expect(visibleRequest).not.toHaveProperty("targetPrice");
    expect(visibleRequest).not.toHaveProperty("maximumPrice");

    const validUntil = new Date(Date.now() + 86400000).toISOString();
    const firstQuote = await sellerACaller.deal.quotations.create({
      dealRequestId: createdRequest.requestId, unitPrice: 100, quantity: 2, currency: "USD", terms: "Initial test terms",
      taxTreatment: "exclusive", deliveryCharge: 8, deliveryLocation: "Test City", paymentTerms: "Test only",
      validUntil, conditions: "No payment or fulfilment", supportingDocumentRefs: [], idempotencyKey: `quote-a-${randomUUID()}`,
    });
    const secondQuote = await sellerBCaller.deal.quotations.create({
      dealRequestId: createdRequest.requestId, unitPrice: 105, quantity: 2, currency: "USD", terms: "Competing test terms",
      taxTreatment: "exclusive", deliveryCharge: 10, deliveryLocation: "Test City", paymentTerms: "Test only",
      validUntil, conditions: "No payment or fulfilment", supportingDocumentRefs: [], idempotencyKey: `quote-b-${randomUUID()}`,
    });

    const counterofferKey = `counter-${randomUUID()}`;
    const counterofferInput = {
      quotationId: firstQuote.quotationId, message: "Disposable integration counteroffer", price: 95, idempotencyKey: counterofferKey,
    };
    const counteroffer = await buyer.deal.quotations.sendMessage(counterofferInput);
    const counterofferReplay = await buyer.deal.quotations.sendMessage(counterofferInput);
    expect(counteroffer).toEqual({ success: true, replayed: false });
    expect(counterofferReplay).toEqual({ success: true, replayed: true });
    const versionsBeforeDecision = await db.select().from(quotationVersions)
      .where(eq(quotationVersions.quotationId, firstQuote.quotationId));
    expect(versionsBeforeDecision.map(version => version.versionNumber).sort()).toEqual([1, 2]);

    await expect(sellerACaller.deal.quotations.decide({
      quotationId: firstQuote.quotationId, decision: "accepted", idempotencyKey: `unauthorized-${randomUUID()}`,
    })).rejects.toThrow(/Only the buyer who created this request/);

    const triggerName = `duodeal_fail_accept_${randomUUID().replaceAll("-", "")}`;
    const connection = await mysql.createConnection(process.env.DATABASE_URL!);
    const failedAcceptanceKey = `failed-accept-${randomUUID()}`;
    try {
      await connection.query(
        `CREATE TRIGGER \`${triggerName}\` BEFORE INSERT ON quotation_acceptances FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'intentional isolated acceptance failure'`,
      );
      await expect(buyer.deal.quotations.decide({
        quotationId: firstQuote.quotationId, decision: "accepted", idempotencyKey: failedAcceptanceKey,
      })).rejects.toThrow();
    } finally {
      await connection.query(`DROP TRIGGER IF EXISTS \`${triggerName}\``);
      await connection.end();
    }

    const [quoteAfterFailure] = await db.select().from(quotations).where(eq(quotations.id, firstQuote.quotationId)).limit(1);
    const [requestAfterFailure] = await db.select().from(dealRequests).where(eq(dealRequests.id, createdRequest.requestId)).limit(1);
    const acceptancesAfterFailure = await db.select().from(quotationAcceptances)
      .where(eq(quotationAcceptances.dealRequestId, createdRequest.requestId));
    expect(quoteAfterFailure.status).toBe("countered");
    expect(requestAfterFailure.status).toBe("in_negotiation");
    expect(acceptancesAfterFailure).toHaveLength(0);

    const decisionKeys = [`accept-a-${randomUUID()}`, `accept-b-${randomUUID()}`];
    const decisions = await Promise.allSettled([
      buyer.deal.quotations.decide({ quotationId: firstQuote.quotationId, decision: "accepted", idempotencyKey: decisionKeys[0] }),
      buyer.deal.quotations.decide({ quotationId: secondQuote.quotationId, decision: "accepted", idempotencyKey: decisionKeys[1] }),
    ]);
    const successfulIndices = decisions.map((decision, index) => decision.status === "fulfilled" ? index : -1).filter(index => index >= 0);
    expect(successfulIndices).toHaveLength(1);

    const winnerIndex = successfulIndices[0];
    const winningQuotationId = winnerIndex === 0 ? firstQuote.quotationId : secondQuote.quotationId;
    const winningKey = decisionKeys[winnerIndex];
    const finalAcceptances = await db.select().from(quotationAcceptances)
      .where(eq(quotationAcceptances.dealRequestId, createdRequest.requestId));
    const finalQuotes = await db.select().from(quotations).where(eq(quotations.dealRequestId, createdRequest.requestId));
    const winningVersions = await db.select().from(quotationVersions)
      .where(eq(quotationVersions.quotationId, winningQuotationId)).orderBy(quotationVersions.versionNumber);
    const [finalRequest] = await db.select().from(dealRequests).where(eq(dealRequests.id, createdRequest.requestId)).limit(1);
    expect(finalAcceptances).toHaveLength(1);
    expect(finalAcceptances[0].quotationId).toBe(winningQuotationId);
    expect(finalAcceptances[0].quotationVersionId).toBe(winningVersions.at(-1)?.id);
    expect(finalAcceptances[0].termsSnapshot).toEqual(winningVersions.at(-1)?.termsSnapshot);
    expect(finalQuotes.filter(quote => quote.status === "accepted")).toHaveLength(1);
    expect(finalQuotes.filter(quote => quote.status === "rejected")).toHaveLength(1);
    expect(finalRequest.status).toBe("fulfilled");

    const replay = await buyer.deal.quotations.decide({
      quotationId: winningQuotationId, decision: "accepted", idempotencyKey: winningKey,
    });
    expect(replay).toEqual({ success: true, replayed: true });
    const acceptancesAfterReplay = await db.select().from(quotationAcceptances)
      .where(eq(quotationAcceptances.dealRequestId, createdRequest.requestId));
    expect(acceptancesAfterReplay).toHaveLength(1);
  });

  it("creates independent groups concurrently and replays concurrent duplicate create keys", async () => {
    const db = await getDb();
    if (!db) throw new Error("Integration database is unavailable.");
    const caller = appRouter.createCaller({ req: {} as never, res: {} as never, user });
    const createInput = (n: number, key = `load-group-${n}-${randomUUID()}`) => ({
      title: `Concurrent group ${n}`, description: "Disposable concurrency fixture", category: "Other" as const,
      targetQuantity: 10, unitPrice: 10, currency: "USD", countryCode: "US", city: "Test City",
      deliveryTerms: "Isolated test", additionalCharges: "None", cancellationTerms: "Test only",
      postThresholdTerms: "No payment or fulfilment", commitmentDeadline: new Date(Date.now() + 86400000).toISOString(),
      idempotencyKey: key,
    });
    const distinctInputs = Array.from({ length: 24 }, (_, index) => createInput(index));
    const sharedKey = `same-group-key-${randomUUID()}`;
    const duplicateInput = createInput(99, sharedKey);
    const results = await Promise.all([
      ...distinctInputs.map(input => caller.deal.groups.create(input)),
      caller.deal.groups.create(duplicateInput),
      caller.deal.groups.create(duplicateInput),
    ]);
    additionalGroupIds.push(...results.map(result => result.groupId).filter((id, index, all) => all.indexOf(id) === index));

    expect(new Set(results.slice(0, 24).map(result => result.groupId)).size).toBe(24);
    expect(results.slice(0, 24).every(result => !result.replayed)).toBe(true);
    const duplicateResults = results.slice(24);
    expect(duplicateResults[0].groupId).toBe(duplicateResults[1].groupId);
    expect(duplicateResults.filter(result => result.replayed)).toHaveLength(1);
    expect(duplicateResults.filter(result => !result.replayed)).toHaveLength(1);

    const persistedGroups = await db.select().from(groupBuys).where(eq(groupBuys.creatorUserId, userId));
    const persistedIds = new Set(persistedGroups.map(group => group.id));
    expect(additionalGroupIds.every(id => persistedIds.has(id))).toBe(true);
    for (const id of additionalGroupIds) {
      const members = await db.select().from(groupBuyMembers).where(eq(groupBuyMembers.groupBuyId, id));
      const events = await db.select().from(groupBuyEvents).where(eq(groupBuyEvents.groupBuyId, id));
      expect(members).toHaveLength(1);
      expect(events.filter(event => event.eventType === "group_created")).toHaveLength(1);
    }
  });

  it.skipIf(!isolated)("rolls back GroupBuy and member rows when the audit insert fails", async () => {
    const db = await getDb();
    if (!db) throw new Error("Integration database is unavailable.");
    const triggerName = `duodeal_fail_event_${randomUUID().replaceAll("-", "")}`;
    const idempotencyKey = `group-rollback-${randomUUID()}`;
    const connection = await mysql.createConnection(process.env.DATABASE_URL!);
    const membersBefore = await db.select({ id: groupBuyMembers.id }).from(groupBuyMembers).where(eq(groupBuyMembers.userId, userId));

    try {
      await connection.query(
        `CREATE TRIGGER \`${triggerName}\` BEFORE INSERT ON group_buy_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'intentional isolated test failure'`,
      );
      const caller = appRouter.createCaller({ req: {} as never, res: {} as never, user });

      await expect(caller.deal.groups.create({
        title: "Rollback integration test", description: "Disposable failure fixture", category: "Other",
        targetQuantity: 10, unitPrice: 10, currency: "USD", countryCode: "US", city: "Test City",
        deliveryTerms: "Isolated test", additionalCharges: "None", cancellationTerms: "Test only",
        postThresholdTerms: "No payment or fulfilment", commitmentDeadline: new Date(Date.now() + 86400000).toISOString(),
        idempotencyKey,
      })).rejects.toThrow();

      const groups = await db.select({ id: groupBuys.id }).from(groupBuys)
        .where(and(eq(groupBuys.creatorUserId, userId), eq(groupBuys.idempotencyKey, idempotencyKey)));
      const events = await db.select({ id: groupBuyEvents.id }).from(groupBuyEvents)
        .where(eq(groupBuyEvents.correlationId, idempotencyKey));
      const membersAfter = await db.select({ id: groupBuyMembers.id }).from(groupBuyMembers).where(eq(groupBuyMembers.userId, userId));

      expect(groups).toHaveLength(0);
      expect(events).toHaveLength(0);
      expect(membersAfter.map(member => member.id)).toEqual(membersBefore.map(member => member.id));
    } finally {
      await connection.query(`DROP TRIGGER IF EXISTS \`${triggerName}\``);
      await connection.end();
    }
  });

  it("rejects expired group joins without persisting a participant", async () => {
    const db = await getDb();
    if (!db) throw new Error("Integration database is unavailable.");
    const creator = appRouter.createCaller({ req: {} as never, res: {} as never, user });
    const createKey = `expired-group-${randomUUID()}`;
    const created = await creator.deal.groups.create({
      title: "Expired join integration test", description: "Disposable expiry fixture", category: "Other",
      targetQuantity: 10, unitPrice: 10, currency: "USD", countryCode: "US", city: "Test City",
      deliveryTerms: "Isolated test", additionalCharges: "None", cancellationTerms: "Test only",
      postThresholdTerms: "No payment or fulfilment", commitmentDeadline: new Date(Date.now() + 86400000).toISOString(),
      idempotencyKey: createKey,
    });
    additionalGroupIds.push(created.groupId);

    const [participantInsert] = await db.insert(users).values({
      openId: `duodeal-expired-join-${randomUUID()}`, name: "Expired Join Integration Participant",
    });
    const expiredParticipantId = Number(participantInsert.insertId);
    participantIds.push(expiredParticipantId);
    const [participant] = await db.select().from(users).where(eq(users.id, expiredParticipantId)).limit(1);
    if (!participant) throw new Error("Could not load expired-join integration participant.");

    await db.update(groupBuys).set({ commitmentDeadline: new Date(Date.now() - 1000) })
      .where(eq(groupBuys.id, created.groupId));
    const joinKey = `expired-join-${randomUUID()}`;
    const participantCaller = appRouter.createCaller({ req: {} as never, res: {} as never, user: participant });

    await expect(participantCaller.deal.groups.join({
      groupId: created.groupId, quantity: 1, participation: "interest", idempotencyKey: joinKey,
    })).rejects.toThrow(/no longer accepting participants/);

    const [group] = await db.select().from(groupBuys).where(eq(groupBuys.id, created.groupId)).limit(1);
    const membership = await db.select({ id: groupBuyMembers.id }).from(groupBuyMembers)
      .where(and(eq(groupBuyMembers.groupBuyId, created.groupId), eq(groupBuyMembers.userId, expiredParticipantId)));
    const joinEvents = await db.select({ id: groupBuyEvents.id }).from(groupBuyEvents)
      .where(and(eq(groupBuyEvents.groupBuyId, created.groupId), eq(groupBuyEvents.actorUserId, expiredParticipantId), eq(groupBuyEvents.correlationId, joinKey)));

    expect(group.currentQuantity).toBe(0);
    expect(membership).toHaveLength(0);
    expect(joinEvents).toHaveLength(0);
  });

  it("serializes an expiring deadline against an in-flight GroupBuy join", async () => {
    const db = await getDb();
    if (!db) throw new Error("Integration database is unavailable.");
    const creator = appRouter.createCaller({ req: {} as never, res: {} as never, user });
    const created = await creator.deal.groups.create({
      title: "Expiry race integration test", description: "Disposable boundary fixture", category: "Other",
      targetQuantity: 10, unitPrice: 10, currency: "USD", countryCode: "US", city: "Test City",
      deliveryTerms: "Isolated test", additionalCharges: "None", cancellationTerms: "Test only",
      postThresholdTerms: "No payment or fulfilment", commitmentDeadline: new Date(Date.now() + 86400000).toISOString(),
      idempotencyKey: `expiry-race-group-${randomUUID()}`,
    });
    additionalGroupIds.push(created.groupId);

    const [participantInsert] = await db.insert(users).values({
      openId: `duodeal-expiry-race-${randomUUID()}`, name: "Expiry Race Participant",
    });
    const participantId = Number(participantInsert.insertId);
    participantIds.push(participantId);
    const [participant] = await db.select().from(users).where(eq(users.id, participantId)).limit(1);
    if (!participant) throw new Error("Could not load expiry-race participant.");
    const participantCaller = appRouter.createCaller({ req: {} as never, res: {} as never, user: participant });
    const joinKey = `expiry-race-join-${randomUUID()}`;
    const connection = await mysql.createConnection(process.env.DATABASE_URL!);
    let transactionOpen = false;

    try {
      await connection.beginTransaction();
      transactionOpen = true;
      await connection.query("SELECT id FROM group_buys WHERE id = ? FOR UPDATE", [created.groupId]);

      let joinSettled = false;
      const joinOutcome = participantCaller.deal.groups.join({
        groupId: created.groupId, quantity: 1, participation: "interest", idempotencyKey: joinKey,
      }).then(
        () => { joinSettled = true; return { ok: true as const }; },
        error => { joinSettled = true; return { ok: false as const, error };
      });
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(joinSettled).toBe(false);

      await connection.query("UPDATE group_buys SET commitment_deadline = ? WHERE id = ?", [new Date(Date.now() - 5000), created.groupId]);
      await connection.commit();
      transactionOpen = false;

      const outcome = await joinOutcome;
      expect(outcome.ok).toBe(false);
      if (outcome.ok) throw new Error("Join unexpectedly succeeded after the deadline was moved past.");
      expect(String(outcome.error)).toContain("no longer accepting participants");

      const [group] = await db.select().from(groupBuys).where(eq(groupBuys.id, created.groupId)).limit(1);
      const membership = await db.select({ id: groupBuyMembers.id }).from(groupBuyMembers)
        .where(and(eq(groupBuyMembers.groupBuyId, created.groupId), eq(groupBuyMembers.userId, participantId)));
      const events = await db.select({ id: groupBuyEvents.id }).from(groupBuyEvents)
        .where(and(eq(groupBuyEvents.groupBuyId, created.groupId), eq(groupBuyEvents.actorUserId, participantId), eq(groupBuyEvents.correlationId, joinKey)));
      const visibleGroup = (await creator.deal.groups.browse()).find(candidate => candidate.id === created.groupId);

      expect(group.status).toBe("open");
      expect(group.currentQuantity).toBe(0);
      expect(visibleGroup?.status).toBe("expired");
      expect(membership).toHaveLength(0);
      expect(events).toHaveLength(0);
    } finally {
      if (transactionOpen) await connection.rollback();
      await connection.end();
    }
  });

  it("serializes pre-threshold withdrawal against a threshold commit and reconciles committed quantity", async () => {
    const db = await getDb();
    if (!db) throw new Error("Integration database is unavailable.");
    const participantIdsForRace: number[] = [];
    for (const label of ["A", "B"]) {
      const [inserted] = await db.insert(users).values({
        openId: `duodeal-withdraw-race-${label}-${randomUUID()}`, name: `Withdrawal Race ${label}`,
      });
      participantIdsForRace.push(Number(inserted.insertId));
    }
    participantIds.push(...participantIdsForRace);
    const [participantA] = await db.select().from(users).where(eq(users.id, participantIdsForRace[0])).limit(1);
    const [participantB] = await db.select().from(users).where(eq(users.id, participantIdsForRace[1])).limit(1);
    if (!participantA || !participantB) throw new Error("Could not load withdrawal-race participants.");
    const callerA = appRouter.createCaller({ req: {} as never, res: {} as never, user: participantA });
    const callerB = appRouter.createCaller({ req: {} as never, res: {} as never, user: participantB });
    const creator = appRouter.createCaller({ req: {} as never, res: {} as never, user });
    const created = await creator.deal.groups.create({
      title: "Withdrawal race integration test", description: "Disposable cancellation boundary fixture", category: "Other",
      targetQuantity: 2, unitPrice: 10, currency: "USD", countryCode: "US", city: "Test City",
      deliveryTerms: "Isolated test", additionalCharges: "None", cancellationTerms: "Test only",
      postThresholdTerms: "No payment or fulfilment", commitmentDeadline: new Date(Date.now() + 86400000).toISOString(),
      idempotencyKey: `withdraw-race-group-${randomUUID()}`,
    });
    additionalGroupIds.push(created.groupId);
    await callerA.deal.groups.join({
      groupId: created.groupId, quantity: 1, participation: "committed", thresholdTermsAccepted: true,
      idempotencyKey: `withdraw-race-initial-${randomUUID()}`,
    });

    const [withdrawal, thresholdCommit] = await Promise.allSettled([
      callerA.deal.groups.join({
        groupId: created.groupId, quantity: 1, participation: "interest", idempotencyKey: `withdraw-race-cancel-${randomUUID()}`,
      }),
      callerB.deal.groups.join({
        groupId: created.groupId, quantity: 1, participation: "committed", thresholdTermsAccepted: true,
        idempotencyKey: `withdraw-race-commit-${randomUUID()}`,
      }),
    ]);
    expect(thresholdCommit.status).toBe("fulfilled");

    const [finalGroup] = await db.select().from(groupBuys).where(eq(groupBuys.id, created.groupId)).limit(1);
    const finalMembers = await db.select().from(groupBuyMembers).where(eq(groupBuyMembers.groupBuyId, created.groupId));
    const committedQuantity = finalMembers
      .filter(member => member.participation === "committed")
      .reduce((total, member) => total + member.quantity, 0);
    const thresholdEvents = await db.select({ id: groupBuyEvents.id }).from(groupBuyEvents)
      .where(and(eq(groupBuyEvents.groupBuyId, created.groupId), eq(groupBuyEvents.eventType, "threshold_reached_and_committed")));
    const notices = await db.select({ userId: userNotifications.userId }).from(userNotifications)
      .where(eq(userNotifications.groupBuyId, created.groupId));

    expect(finalGroup.currentQuantity).toBe(committedQuantity);
    expect(finalGroup.currentQuantity).toBe(withdrawal.status === "fulfilled" ? 1 : 2);
    if (withdrawal.status === "fulfilled") {
      expect(finalGroup.status).toBe("open");
      expect(finalMembers.find(member => member.userId === participantA.id)?.participation).toBe("interest");
      expect(finalMembers.find(member => member.userId === participantB.id)?.participation).toBe("committed");
      expect(thresholdEvents).toHaveLength(0);
      expect(notices).toHaveLength(0);
    } else {
      expect(String(withdrawal.reason)).toContain("no longer accepting participants");
      expect(finalGroup.status).toBe("committed");
      expect(finalMembers.filter(member => member.participation === "committed" && member.triggeredAt !== null)).toHaveLength(2);
      expect(thresholdEvents).toHaveLength(1);
      expect(notices.map(notice => notice.userId).sort()).toEqual([...participantIdsForRace].sort());
    }
  });

  it("rolls back threshold state, membership and inbox notices when notification insertion fails", async () => {
    const db = await getDb();
    if (!db) throw new Error("Integration database is unavailable.");
    const participantFixtureIds: number[] = [];
    for (const label of ["A", "B"]) {
      const [inserted] = await db.insert(users).values({ openId: `notif-fail-${label}-${randomUUID()}`, name: `Notification Failure ${label}` });
      participantFixtureIds.push(Number(inserted.insertId));
    }
    participantIds.push(...participantFixtureIds);
    const [participantA] = await db.select().from(users).where(eq(users.id, participantFixtureIds[0])).limit(1);
    const [participantB] = await db.select().from(users).where(eq(users.id, participantFixtureIds[1])).limit(1);
    const callerA = appRouter.createCaller({ req: {} as never, res: {} as never, user: participantA });
    const callerB = appRouter.createCaller({ req: {} as never, res: {} as never, user: participantB });
    const creator = appRouter.createCaller({ req: {} as never, res: {} as never, user });
    const created = await creator.deal.groups.create({
      title: "Notification rollback integration test", description: "Disposable failure fixture", category: "Other",
      targetQuantity: 2, unitPrice: 10, currency: "USD", countryCode: "US", city: "Test City",
      deliveryTerms: "Isolated test", additionalCharges: "None", cancellationTerms: "Test only",
      postThresholdTerms: "No payment or fulfilment", commitmentDeadline: new Date(Date.now() + 86400000).toISOString(),
      idempotencyKey: `notification-rollback-group-${randomUUID()}`,
    });
    additionalGroupIds.push(created.groupId);
    await callerA.deal.groups.join({
      groupId: created.groupId, quantity: 1, participation: "committed", thresholdTermsAccepted: true,
      idempotencyKey: `notification-rollback-a-${randomUUID()}`,
    });

    const keyB = `notification-rollback-b-${randomUUID()}`;
    const inputB = { groupId: created.groupId, quantity: 1, participation: "committed" as const, thresholdTermsAccepted: true, idempotencyKey: keyB };
    const triggerName = `duodeal_fail_notification_${randomUUID().replaceAll("-", "")}`;
    const connection = await mysql.createConnection(process.env.DATABASE_URL!);
    try {
      await connection.query(
        `CREATE TRIGGER \`${triggerName}\` BEFORE INSERT ON user_notifications FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'intentional isolated notification failure'`,
      );
      await expect(callerB.deal.groups.join(inputB)).rejects.toThrow();
    } finally {
      await connection.query(`DROP TRIGGER IF EXISTS \`${triggerName}\``);
      await connection.end();
    }

    const [groupAfterFailure] = await db.select().from(groupBuys).where(eq(groupBuys.id, created.groupId)).limit(1);
    const membersAfterFailure = await db.select().from(groupBuyMembers).where(eq(groupBuyMembers.groupBuyId, created.groupId));
    const notificationsAfterFailure = await db.select().from(userNotifications).where(eq(userNotifications.groupBuyId, created.groupId));
    expect(groupAfterFailure.currentQuantity).toBe(1);
    expect(groupAfterFailure.status).toBe("open");
    expect(membersAfterFailure.filter(member => member.triggeredAt !== null)).toHaveLength(0);
    expect(membersAfterFailure.some(member => member.userId === participantB.id)).toBe(false);
    expect(notificationsAfterFailure).toHaveLength(0);

    await callerB.deal.groups.join(inputB);
    const [groupAfterRetry] = await db.select().from(groupBuys).where(eq(groupBuys.id, created.groupId)).limit(1);
    const notificationsAfterRetry = await db.select().from(userNotifications).where(eq(userNotifications.groupBuyId, created.groupId));
    expect(groupAfterRetry.status).toBe("committed");
    expect(notificationsAfterRetry.map(notification => notification.userId).sort()).toEqual([...participantFixtureIds].sort());
  });

  it("keeps interest non-binding, requires consent, and triggers opted-in quantities once at threshold", async () => {
    const db = await getDb();
    if (!db) throw new Error("Integration database is unavailable.");
    const ids: number[] = [];
    for (const label of ["A", "B"]) {
      const [inserted] = await db.insert(users).values({ openId: `duodeal-groupbuy-${label}-${randomUUID()}`, name: `GroupBuy Participant ${label}` });
      ids.push(Number(inserted.insertId));
    }
    participantIds.push(...ids);
    const [userA] = await db.select().from(users).where(eq(users.id, ids[0])).limit(1);
    const [userB] = await db.select().from(users).where(eq(users.id, ids[1])).limit(1);
    const callerA = appRouter.createCaller({ req: {} as never, res: {} as never, user: userA });
    const callerB = appRouter.createCaller({ req: {} as never, res: {} as never, user: userB });
    const creator = appRouter.createCaller({ req: {} as never, res: {} as never, user });
    const created = await creator.deal.groups.create({
      title: "Staging threshold test", description: "Disposable fixture", category: "Other", targetQuantity: 2,
      unitPrice: 100, currency: "ZAR", countryCode: "ZA", city: "Johannesburg",
      deliveryTerms: "Staging only", additionalCharges: "None", cancellationTerms: "Test only",
      postThresholdTerms: "No payment or fulfilment is performed by this test.",
      commitmentDeadline: new Date(Date.now() + 86400000).toISOString(), idempotencyKey: `group-${randomUUID()}`,
    });
    groupId = created.groupId;

    await callerA.deal.groups.join({ groupId, quantity: 2, participation: "interest", idempotencyKey: `interest-${randomUUID()}` });
    let [group] = await db.select().from(groupBuys).where(eq(groupBuys.id, groupId)).limit(1);
    expect(group.currentQuantity).toBe(0);
    expect(group.status).toBe("open");
    await expect(callerA.deal.groups.join({ groupId, quantity: 1, participation: "committed", idempotencyKey: `no-consent-${randomUUID()}` }))
      .rejects.toThrow(/Confirm that the disclosed GroupBuy threshold terms/);

    const keyA = `commit-a-${randomUUID()}`;
    const keyB = `commit-b-${randomUUID()}`;
    const duplicateInput = { groupId, quantity: 1, participation: "committed" as const, thresholdTermsAccepted: true, idempotencyKey: keyA };
    const simultaneousDuplicate = await Promise.all([
      callerA.deal.groups.join(duplicateInput),
      callerA.deal.groups.join(duplicateInput),
    ]);
    expect(simultaneousDuplicate.filter(result => result.replayed)).toHaveLength(1);
    expect(simultaneousDuplicate.filter(result => !result.replayed)).toHaveLength(1);
    [group] = await db.select().from(groupBuys).where(eq(groupBuys.id, groupId)).limit(1);
    expect(group.currentQuantity).toBe(1);
    const duplicateEvents = await db.select().from(groupBuyEvents)
      .where(and(eq(groupBuyEvents.groupBuyId, groupId), eq(groupBuyEvents.actorUserId, userA.id), eq(groupBuyEvents.correlationId, keyA)));
    expect(duplicateEvents).toHaveLength(1);

    const concurrentParticipants = await Promise.all([
      callerA.deal.groups.join(duplicateInput),
      callerB.deal.groups.join({ groupId, quantity: 1, participation: "committed", thresholdTermsAccepted: true, idempotencyKey: keyB }),
    ]);
    expect(concurrentParticipants.filter(result => result.replayed)).toHaveLength(1);
    expect(concurrentParticipants.filter(result => !result.replayed)).toHaveLength(1);
    [group] = await db.select().from(groupBuys).where(eq(groupBuys.id, groupId)).limit(1);
    const members = await db.select().from(groupBuyMembers).where(eq(groupBuyMembers.groupBuyId, groupId));
    const thresholdEvents = await db.select().from(groupBuyEvents)
      .where(and(eq(groupBuyEvents.groupBuyId, groupId), eq(groupBuyEvents.eventType, "threshold_reached_and_committed")));
    expect(group.status).toBe("committed");
    expect(group.currentQuantity).toBe(2);
    expect(members.filter(member => member.participation === "committed" && member.triggeredAt !== null)).toHaveLength(2);
    expect(members.filter(member => member.participation === "committed").every(member => member.thresholdTermsAcceptedAt && member.acceptedTermsSnapshot)).toBe(true);
    expect(thresholdEvents).toHaveLength(1);

    const visibleHistory = await callerA.deal.groups.events({ groupId });
    const visibleHistoryForB = await callerB.deal.groups.events({ groupId });
    expect(visibleHistory.map(event => event.eventType)).toEqual(["group_created", "threshold_reached_and_committed"]);
    expect(visibleHistoryForB).toEqual(visibleHistory);
    expect(Object.keys(visibleHistory[0]).sort()).toEqual(["createdAt", "eventType", "id", "newState", "previousState", "quantity"]);
    expect(visibleHistory.some(event => event.eventType === "threshold_commitment_triggered")).toBe(false);
    expect(visibleHistory.some(event => "terms" in event || "actorUserId" in event || "actorName" in event)).toBe(false);

    const inboxA = await callerA.deal.notifications.mine();
    const inboxB = await callerB.deal.notifications.mine();
    const creatorInbox = await creator.deal.notifications.mine();
    const groupNotifications = await db.select().from(userNotifications).where(eq(userNotifications.groupBuyId, groupId));
    expect(inboxA).toHaveLength(1);
    expect(inboxB).toHaveLength(1);
    expect(creatorInbox).toHaveLength(0);
    expect(groupNotifications).toHaveLength(2);
    expect(groupNotifications.map(notification => notification.userId).sort()).toEqual([userA.id, userB.id].sort());
    expect(inboxA[0].id).not.toBe(inboxB[0].id);
    expect(inboxA[0].body).toContain("No payment or fulfilment has occurred");

    const otherParticipantNotification = groupNotifications.find(notification => notification.userId === userB.id)!;
    await expect(callerA.deal.notifications.markRead({
      notificationId: otherParticipantNotification.id, idempotencyKey: `unauthorized-notification-read-${randomUUID()}`,
    })).rejects.toThrow(/Notification not found/);
    const readKey = `notification-read-${randomUUID()}`;
    const firstRead = await callerA.deal.notifications.markRead({ notificationId: inboxA[0].id, idempotencyKey: readKey });
    const readReplay = await callerA.deal.notifications.markRead({ notificationId: inboxA[0].id, idempotencyKey: readKey });
    expect(firstRead).toEqual({ success: true, replayed: false });
    expect(readReplay).toEqual({ success: true, replayed: true });
    const [readRow] = await db.select().from(userNotifications).where(eq(userNotifications.id, inboxA[0].id)).limit(1);
    expect(readRow.readAt).not.toBeNull();
    expect(readRow.readIdempotencyKey).toBe(readKey);

    const replay = await callerB.deal.groups.join({ groupId, quantity: 1, participation: "committed", thresholdTermsAccepted: true, idempotencyKey: keyB });
    expect(replay).toEqual({ success: true, replayed: true });
    const groupNotificationsAfterReplay = await db.select().from(userNotifications).where(eq(userNotifications.groupBuyId, groupId));
    expect(groupNotificationsAfterReplay).toHaveLength(2);
  });
});
