import { randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { getDb } from "./db";
import { dealRequests, groupBuyEvents, groupBuyMembers, groupBuys, users } from "../drizzle/schema";
import { ENVIRONMENTS } from "../scripts/staging/env.mjs";

const enabled = process.env.DUODEAL_DATABASE_ENV === "staging"
  && process.env.DATABASE_URL?.length > 0;

describe.skipIf(!enabled)("staging integration: request idempotency", () => {
  let userId: number;
  let user: typeof users.$inferSelect;
  let requestId: number | undefined;
  let idempotencyKey: string;
  let groupId: number | undefined;
  let participantIds: number[] = [];

  beforeAll(async () => {
    const connection = await mysql.createConnection(process.env.DATABASE_URL!);
    try {
      const [[identity]] = await connection.query("SELECT DATABASE() AS databaseName, CURRENT_USER() AS authenticatedUser");
      const expected = ENVIRONMENTS.staging;
      if (identity.databaseName !== expected.database || !String(identity.authenticatedUser).includes(expected.user)) {
        throw new Error("Refusing integration test: database identity is not the restricted DUODEAL staging identity.");
      }
    } finally {
      await connection.end();
    }

    const db = await getDb();
    if (!db) throw new Error("Staging database is unavailable.");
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
    if (requestId) await db.delete(dealRequests).where(eq(dealRequests.id, requestId));
    if (groupId) await db.delete(groupBuys).where(eq(groupBuys.id, groupId));
    if (participantIds.length) await db.delete(users).where((await import("drizzle-orm")).inArray(users.id, participantIds));
    await db.delete(users).where(eq(users.id, userId));
  });

  it("returns the original cached response and persists only one request on retry", async () => {
    const db = await getDb();
    if (!db) throw new Error("Staging database is unavailable.");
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

  it("keeps interest non-binding, requires consent, and triggers opted-in quantities once at threshold", async () => {
    const db = await getDb();
    if (!db) throw new Error("Staging database is unavailable.");
    const ids: number[] = [];
    for (const label of ["A", "B"]) {
      const [inserted] = await db.insert(users).values({ openId: `duodeal-groupbuy-${label}-${randomUUID()}`, name: `GroupBuy Participant ${label}` });
      ids.push(Number(inserted.insertId));
    }
    participantIds = ids;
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
    await callerA.deal.groups.join({ groupId, quantity: 1, participation: "committed", thresholdTermsAccepted: true, idempotencyKey: keyA });
    await callerB.deal.groups.join({ groupId, quantity: 1, participation: "committed", thresholdTermsAccepted: true, idempotencyKey: keyB });
    [group] = await db.select().from(groupBuys).where(eq(groupBuys.id, groupId)).limit(1);
    const members = await db.select().from(groupBuyMembers).where(eq(groupBuyMembers.groupBuyId, groupId));
    const thresholdEvents = await db.select().from(groupBuyEvents)
      .where(and(eq(groupBuyEvents.groupBuyId, groupId), eq(groupBuyEvents.eventType, "threshold_reached_and_committed")));
    expect(group.status).toBe("committed");
    expect(group.currentQuantity).toBe(2);
    expect(members.filter(member => member.participation === "committed" && member.triggeredAt !== null)).toHaveLength(2);
    expect(members.filter(member => member.participation === "committed").every(member => member.thresholdTermsAcceptedAt && member.acceptedTermsSnapshot)).toBe(true);
    expect(thresholdEvents).toHaveLength(1);

    const replay = await callerB.deal.groups.join({ groupId, quantity: 1, participation: "committed", thresholdTermsAccepted: true, idempotencyKey: keyB });
    expect(replay).toEqual({ success: true, replayed: true });
  });
});
