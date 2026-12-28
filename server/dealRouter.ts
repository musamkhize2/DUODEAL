import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  dealRequests,
  dealRequestEvents,
  dealRequestMatches,
  groupBuyEvents,
  groupBuyMembers,
  groupBuys,
  listings,
  merchantProfiles,
  negotiationEvents,
  quotationAcceptances,
  quotations,
  quotationVersions,
  users,
  userNotifications,
} from "../drizzle/schema";
import { getDb } from "./db";
import { ENV } from "./_core/env";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";

const categories = ["Building & hardware", "FMCG & groceries", "Wholesale & surplus", "Services", "Other"] as const;
const currency = z.string().trim().regex(/^[A-Za-z]{3}$/).transform((value) => value.toUpperCase());
const countryCode = z.string().trim().regex(/^[A-Za-z]{2}$/).transform((value) => value.toUpperCase());
const money = z.number().positive().max(999999999);
const text = (max = 4000) => z.string().trim().min(1).max(max);

async function dbOrFail() {
  const db = await getDb();
  if (!db) throw new Error("Marketplace database is unavailable.");
  return db;
}

function isDuplicateKeyError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const candidate = current as { code?: unknown; errno?: unknown; cause?: unknown };
    if (candidate.code === "ER_DUP_ENTRY" || Number(candidate.errno) === 1062) return true;
    current = candidate.cause;
  }
  return false;
}

async function negotiationContext(quotationId: number, actorId: number) {
  const db = await dbOrFail();
  const [row] = await db.select({
    quotation: quotations,
    request: dealRequests,
  }).from(quotations)
    .innerJoin(dealRequests, eq(quotations.dealRequestId, dealRequests.id))
    .where(eq(quotations.id, quotationId)).limit(1);
  if (!row) throw new Error("Quotation not found.");
  if (row.quotation.sellerUserId !== actorId && row.request.buyerUserId !== actorId) {
    throw new Error("You are not a participant in this negotiation.");
  }
  return { db, quotation: row.quotation, request: row.request };
}

export const dealRouter = router({
  profile: router({
    mine: protectedProcedure.query(async ({ ctx }) => {
      const db = await dbOrFail();
      const [profile] = await db.select().from(merchantProfiles)
        .where(eq(merchantProfiles.ownerUserId, ctx.user.id)).limit(1);
      return profile ?? null;
    }),
    create: protectedProcedure.input(z.object({
      businessName: text(180),
      businessType: text(80),
      countryCode,
      city: text(120),
      idempotencyKey: z.string().min(8).max(100),
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
      const [existing] = await db.select({ id: merchantProfiles.id, idempotencyKey: merchantProfiles.idempotencyKey }).from(merchantProfiles)
        .where(eq(merchantProfiles.ownerUserId, ctx.user.id)).limit(1);
      if (existing) {
        if (existing.idempotencyKey === input.idempotencyKey) return { success: true, replayed: true };
        throw new Error("A merchant profile already exists for this account.");
      }
      await db.insert(merchantProfiles).values({ ...input, ownerUserId: ctx.user.id, verificationStatus: "pending" });
      return { success: true, replayed: false };
    }),
  }),
  listings: router({
    browse: publicProcedure.input(z.object({ search: z.string().trim().max(120).default(""), category: z.string().max(80).optional() }).optional())
      .query(async ({ input }) => {
        const db = await dbOrFail();
        const rows = await db.select({
          listing: {
            id: listings.id, title: listings.title, description: listings.description, category: listings.category,
            price: listings.price, currency: listings.currency, quantityAvailable: listings.quantityAvailable,
            minimumOrder: listings.minimumOrder, countryCode: listings.countryCode, city: listings.city,
            deliveryTerms: listings.deliveryTerms, expiresAt: listings.expiresAt, status: listings.status,
            createdAt: listings.createdAt,
          },
          sellerName: users.name,
          merchantName: merchantProfiles.businessName,
          verificationStatus: merchantProfiles.verificationStatus,
        }).from(listings)
          .innerJoin(users, eq(listings.sellerUserId, users.id))
          .leftJoin(merchantProfiles, eq(listings.merchantProfileId, merchantProfiles.id))
          .where(and(eq(listings.status, "published"), or(isNull(listings.expiresAt), gt(listings.expiresAt, new Date()))))
          .orderBy(desc(listings.createdAt)).limit(100);
        const search = input?.search?.toLowerCase() ?? "";
        return rows.filter((row) => (!input?.category || row.listing.category === input.category)
          && (!search || `${row.listing.title} ${row.listing.description} ${row.listing.city} ${row.listing.category}`.toLowerCase().includes(search)));
      }),
    create: protectedProcedure.input(z.object({
      title: text(180), description: text(), category: z.enum(categories), price: money,
      currency, quantityAvailable: z.number().int().positive().max(100000000),
      minimumOrder: z.number().int().positive().max(100000000), countryCode, city: text(120),
      deliveryTerms: z.string().trim().max(1500).default(""),
      expiresAt: z.string().datetime().optional(),
      idempotencyKey: z.string().min(8).max(100),
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
      const [existing] = await db.select({ id: listings.id }).from(listings)
        .where(and(eq(listings.sellerUserId, ctx.user.id), eq(listings.idempotencyKey, input.idempotencyKey))).limit(1);
      if (existing) return { success: true, listingId: existing.id, replayed: true };
      const [profile] = await db.select().from(merchantProfiles)
        .where(eq(merchantProfiles.ownerUserId, ctx.user.id)).limit(1);
      await db.insert(listings).values({
        ...input,
        sellerUserId: ctx.user.id,
        merchantProfileId: profile?.id ?? null,
        price: input.price.toFixed(2),
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        status: "published",
      });
      return { success: true, replayed: false };
    }),
    mine: protectedProcedure.query(async ({ ctx }) => {
      const db = await dbOrFail();
      return db.select().from(listings).where(eq(listings.sellerUserId, ctx.user.id)).orderBy(desc(listings.createdAt));
    }),
  }),
  requests: router({
    openForSellers: publicProcedure.query(async ({ ctx }) => {
      const db = await dbOrFail();
      const fields = {
        id: dealRequests.id, title: dealRequests.title, description: dealRequests.description,
        category: dealRequests.category, quantity: dealRequests.quantity, currency: dealRequests.currency,
        countryCode: dealRequests.countryCode, city: dealRequests.city, deliveryRequirements: dealRequests.deliveryRequirements,
        requiredBy: dealRequests.requiredBy, allowsGroupPurchase: dealRequests.allowsGroupPurchase,
        createdAt: dealRequests.createdAt,
      };
      const active = and(inArray(dealRequests.status, ["open", "in_negotiation"]), or(isNull(dealRequests.requiredBy), gt(dealRequests.requiredBy, new Date())));
      const publicRows = await db.select(fields).from(dealRequests)
        .where(and(active, eq(dealRequests.visibility, "public"))).orderBy(desc(dealRequests.createdAt)).limit(100);
      if (!ctx.user) return publicRows;
      const matchedRows = await db.select(fields).from(dealRequests)
        .innerJoin(dealRequestMatches, and(eq(dealRequestMatches.dealRequestId, dealRequests.id), eq(dealRequestMatches.supplierUserId, ctx.user.id)))
        .where(and(active, eq(dealRequests.visibility, "matched"))).orderBy(desc(dealRequests.createdAt)).limit(100);
      return [...publicRows, ...matchedRows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 100);
    }),
    matchableSuppliers: protectedProcedure.query(async () => {
      const db = await dbOrFail();
      return db.selectDistinct({
        id: listings.sellerUserId,
        name: users.name,
        businessName: merchantProfiles.businessName,
        city: merchantProfiles.city,
        countryCode: merchantProfiles.countryCode,
      }).from(listings)
        .innerJoin(users, eq(listings.sellerUserId, users.id))
        .leftJoin(merchantProfiles, eq(merchantProfiles.ownerUserId, users.id))
        .where(and(eq(listings.status, "published"), or(isNull(listings.expiresAt), gt(listings.expiresAt, new Date()))))
        .limit(100);
    }),
    create: protectedProcedure.input(z.object({
      title: text(180), description: text(), category: z.enum(categories), quantity: z.number().int().positive().max(100000000),
      targetPrice: money.optional(), maximumPrice: money.optional(), currency, countryCode, city: text(120),
      deliveryRequirements: z.string().trim().max(1500).default(""), requiredBy: z.string().datetime().optional(),
      allowsGroupPurchase: z.boolean().default(false),
      visibility: z.enum(["private", "matched", "public"]).default("private"),
      matchedSupplierIds: z.array(z.number().int().positive()).max(100).default([]),
      idempotencyKey: z.string().min(8).max(100),
    }).superRefine((input, ctx) => {
      if (input.targetPrice && input.maximumPrice && input.targetPrice > input.maximumPrice) {
        ctx.addIssue({ code: "custom", message: "Target price cannot exceed your maximum authorized price.", path: ["targetPrice"] });
      }
      if (input.visibility === "matched" && input.matchedSupplierIds.length === 0) {
        ctx.addIssue({ code: "custom", message: "Choose at least one supplier for a matched request.", path: ["matchedSupplierIds"] });
      }
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
      const requiredBy = input.requiredBy ? new Date(input.requiredBy) : null;
      if (requiredBy && requiredBy <= new Date()) throw new Error("The required-by date must be in the future.");
      return db.transaction(async (tx) => {
        const [existing] = await tx.select({ id: dealRequests.id }).from(dealRequests)
          .where(and(eq(dealRequests.buyerUserId, ctx.user.id), eq(dealRequests.idempotencyKey, input.idempotencyKey))).limit(1);
        if (existing) return { success: true, requestId: existing.id, replayed: true };
        if (input.visibility === "matched") {
          const suppliers = await tx.select({ id: users.id }).from(users).where(inArray(users.id, input.matchedSupplierIds));
          if (suppliers.length !== new Set(input.matchedSupplierIds).size || input.matchedSupplierIds.includes(ctx.user.id)) {
            throw new Error("One or more selected suppliers are invalid.");
          }
        }
        const result = await tx.insert(dealRequests).values({
          buyerUserId: ctx.user.id, title: input.title, description: input.description, category: input.category,
          quantity: input.quantity, targetPrice: input.targetPrice?.toFixed(2) ?? null,
          maximumPrice: input.maximumPrice?.toFixed(2) ?? null, currency: input.currency, countryCode: input.countryCode,
          city: input.city, deliveryRequirements: input.deliveryRequirements, requiredBy,
          allowsGroupPurchase: input.allowsGroupPurchase ? 1 : 0, visibility: input.visibility,
          idempotencyKey: input.idempotencyKey ?? null, status: "open",
        });
        const requestId = Number(result[0].insertId);
        if (input.visibility === "matched") await tx.insert(dealRequestMatches).values(input.matchedSupplierIds.map(supplierUserId => ({
          dealRequestId: requestId, supplierUserId, createdByUserId: ctx.user.id,
        })));
        await tx.insert(dealRequestEvents).values({ dealRequestId: requestId, actorUserId: ctx.user.id, eventType: "created", visibility: input.visibility, correlationId: input.idempotencyKey });
        return { success: true, requestId, replayed: false };
      });
    }),
    setVisibility: protectedProcedure.input(z.object({
      requestId: z.number().int().positive(), visibility: z.enum(["private", "matched", "public"]),
      matchedSupplierIds: z.array(z.number().int().positive()).max(100).default([]),
      idempotencyKey: z.string().min(8).max(100),
    })).mutation(async ({ ctx, input }) => {
      if (input.visibility === "matched" && !input.matchedSupplierIds.length) throw new Error("Choose at least one supplier for a matched request.");
      const db = await dbOrFail();
      return db.transaction(async (tx) => {
        const [request] = await tx.select().from(dealRequests).where(eq(dealRequests.id, input.requestId)).limit(1).for("update");
        if (!request || request.buyerUserId !== ctx.user.id) throw new Error("Deal request not found or not owned by this account.");
        const [replay] = await tx.select({ id: dealRequestEvents.id }).from(dealRequestEvents)
          .where(and(eq(dealRequestEvents.dealRequestId, input.requestId), eq(dealRequestEvents.actorUserId, ctx.user.id), eq(dealRequestEvents.correlationId, input.idempotencyKey))).limit(1);
        if (replay) return { success: true, replayed: true };
        if (input.visibility === "matched") {
          const suppliers = await tx.select({ id: users.id }).from(users).where(inArray(users.id, input.matchedSupplierIds));
          if (suppliers.length !== new Set(input.matchedSupplierIds).size || input.matchedSupplierIds.includes(ctx.user.id)) throw new Error("One or more selected suppliers are invalid.");
        }
        await tx.delete(dealRequestMatches).where(eq(dealRequestMatches.dealRequestId, input.requestId));
        if (input.visibility === "matched") await tx.insert(dealRequestMatches).values(input.matchedSupplierIds.map(supplierUserId => ({ dealRequestId: input.requestId, supplierUserId, createdByUserId: ctx.user.id })));
        await tx.update(dealRequests).set({ visibility: input.visibility }).where(eq(dealRequests.id, input.requestId));
        await tx.insert(dealRequestEvents).values({ dealRequestId: input.requestId, actorUserId: ctx.user.id, eventType: "visibility_changed", visibility: input.visibility, correlationId: input.idempotencyKey });
        return { success: true, replayed: false };
      });
    }),
    mine: protectedProcedure.query(async ({ ctx }) => {
      const db = await dbOrFail();
      return db.select().from(dealRequests).where(eq(dealRequests.buyerUserId, ctx.user.id)).orderBy(desc(dealRequests.createdAt));
    }),
  }),
  groups: router({
    browse: publicProcedure.query(async () => {
      const db = await dbOrFail();
      const groups = await db.select({
        id: groupBuys.id, title: groupBuys.title, description: groupBuys.description, category: groupBuys.category,
        targetQuantity: groupBuys.targetQuantity, currentQuantity: groupBuys.currentQuantity, unitPrice: groupBuys.unitPrice,
        targetUnitPrice: groupBuys.targetUnitPrice, currency: groupBuys.currency, countryCode: groupBuys.countryCode,
        city: groupBuys.city, deliveryTerms: groupBuys.deliveryTerms, additionalCharges: groupBuys.additionalCharges,
        cancellationTerms: groupBuys.cancellationTerms, postThresholdTerms: groupBuys.postThresholdTerms,
        commitmentDeadline: groupBuys.commitmentDeadline, status: groupBuys.status, createdAt: groupBuys.createdAt,
      }).from(groupBuys).where(inArray(groupBuys.status, ["open", "target_reached", "committed", "fulfilment_pending", "completed", "expired", "cancelled", "failed"])).orderBy(desc(groupBuys.createdAt)).limit(100);
      if (!groups.length) return [];
      const members = await db.select({ groupBuyId: groupBuyMembers.groupBuyId, participation: groupBuyMembers.participation })
        .from(groupBuyMembers).where(inArray(groupBuyMembers.groupBuyId, groups.map(group => group.id)));
      return groups.map(group => ({
        ...group,
        status: group.commitmentDeadline <= new Date() && group.status === "open" ? "expired" as const : group.status,
        interestedCount: members.filter(member => member.groupBuyId === group.id && member.participation === "interest").length,
        committedCount: members.filter(member => member.groupBuyId === group.id && member.participation === "committed").length,
      }));
    }),
    create: protectedProcedure.input(z.object({
      title: text(180), description: text(), category: z.enum(categories), targetQuantity: z.number().int().min(2).max(10000000),
      unitPrice: money, targetUnitPrice: money.optional(), currency, countryCode, city: text(120),
      deliveryTerms: text(1000), additionalCharges: text(1000), cancellationTerms: text(1000), postThresholdTerms: text(1000),
      commitmentDeadline: z.string().datetime(),
      idempotencyKey: z.string().min(8).max(100),
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
      const deadline = new Date(input.commitmentDeadline);
      if (deadline <= new Date()) throw new Error("The commitment deadline must be in the future.");
      try {
        return await db.transaction(async (tx) => {
          const [existing] = await tx.select({ id: groupBuys.id }).from(groupBuys)
            .where(and(eq(groupBuys.creatorUserId, ctx.user.id), eq(groupBuys.idempotencyKey, input.idempotencyKey))).limit(1);
          if (existing) return { success: true, groupId: existing.id, replayed: true };
          const result = await tx.insert(groupBuys).values({
            ...input, creatorUserId: ctx.user.id,
            unitPrice: input.unitPrice.toFixed(2), targetUnitPrice: input.targetUnitPrice?.toFixed(2) ?? null,
            commitmentDeadline: deadline, currentQuantity: 0, status: "open", idempotencyKey: input.idempotencyKey,
          });
          const groupId = Number(result[0].insertId);
          await tx.insert(groupBuyMembers).values({ groupBuyId: groupId, userId: ctx.user.id, quantity: 0, participation: "interest" });
          await tx.insert(groupBuyEvents).values({ groupBuyId: groupId, actorUserId: ctx.user.id, eventType: "group_created", previousState: null, newState: "open", quantity: 0, terms: { title: input.title, targetQuantity: input.targetQuantity, unitPrice: input.unitPrice, currency: input.currency, commitmentDeadline: deadline.toISOString() }, correlationId: input.idempotencyKey });
          return { success: true, groupId, replayed: false };
        });
      } catch (error) {
        // The preflight read is not a lock. A concurrent request with the same key
        // can win the unique index between that read and insert; replay its result.
        if (!isDuplicateKeyError(error)) throw error;
        const [existing] = await db.select({ id: groupBuys.id }).from(groupBuys)
          .where(and(eq(groupBuys.creatorUserId, ctx.user.id), eq(groupBuys.idempotencyKey, input.idempotencyKey))).limit(1);
        if (!existing) throw error;
        return { success: true, groupId: existing.id, replayed: true };
      }
    }),
    join: protectedProcedure.input(z.object({ groupId: z.number().int().positive(), quantity: z.number().int().positive().max(1000000), participation: z.enum(["interest", "committed"]), thresholdTermsAccepted: z.boolean().optional(), idempotencyKey: z.string().min(8).max(100) }))
      .mutation(async ({ ctx, input }) => {
        const db = await dbOrFail();
        return db.transaction(async (tx) => {
          const [group] = await tx.select().from(groupBuys).where(eq(groupBuys.id, input.groupId)).limit(1).for("update");
          if (!group) throw new Error("This group purchase no longer exists.");
          const [replay] = await tx.select({ id: groupBuyEvents.id }).from(groupBuyEvents)
            .where(and(eq(groupBuyEvents.groupBuyId, input.groupId), eq(groupBuyEvents.actorUserId, ctx.user.id), eq(groupBuyEvents.correlationId, input.idempotencyKey))).limit(1);
          if (replay) return { success: true, replayed: true };
          if (group.status !== "open" || group.commitmentDeadline <= new Date()) throw new Error("This group purchase is no longer accepting participants.");
          if (input.participation === "committed" && input.thresholdTermsAccepted !== true) throw new Error("Confirm that the disclosed GroupBuy threshold terms apply before submitting a qualifying commitment.");
          const [member] = await tx.select().from(groupBuyMembers)
            .where(and(eq(groupBuyMembers.groupBuyId, input.groupId), eq(groupBuyMembers.userId, ctx.user.id))).limit(1).for("update");
          if (group.creatorUserId === ctx.user.id && input.quantity > 0 && !member) throw new Error("The creator is already listed as a participant.");
          const previous = member?.participation === "committed" ? member.quantity : 0;
          const next = input.participation === "committed" ? input.quantity : 0;
          const total = Math.max(0, group.currentQuantity + next - previous);
          const termsSnapshot = {
            title: group.title, description: group.description, category: group.category,
            targetQuantity: group.targetQuantity, unitPrice: group.unitPrice, targetUnitPrice: group.targetUnitPrice,
            currency: group.currency, countryCode: group.countryCode, city: group.city,
            deliveryTerms: group.deliveryTerms, additionalCharges: group.additionalCharges,
            commitmentDeadline: group.commitmentDeadline.toISOString(), cancellationTerms: group.cancellationTerms,
            postThresholdTerms: group.postThresholdTerms,
          };
          if (member) {
            await tx.update(groupBuyMembers).set({
              quantity: input.quantity, participation: input.participation,
              thresholdTermsAcceptedAt: input.participation === "committed" ? new Date() : null,
              acceptedTermsSnapshot: input.participation === "committed" ? termsSnapshot : null,
              triggeredAt: null,
            })
              .where(eq(groupBuyMembers.id, member.id));
          } else {
            await tx.insert(groupBuyMembers).values({
              groupBuyId: input.groupId, userId: ctx.user.id, quantity: input.quantity, participation: input.participation,
              thresholdTermsAcceptedAt: input.participation === "committed" ? new Date() : null,
              acceptedTermsSnapshot: input.participation === "committed" ? termsSnapshot : null,
            });
          }
          const thresholdReached = group.status === "open" && next > 0 && total >= group.targetQuantity;
          if (thresholdReached) {
            const eligible = await tx.select().from(groupBuyMembers)
              .where(and(eq(groupBuyMembers.groupBuyId, input.groupId), eq(groupBuyMembers.participation, "committed"), isNull(groupBuyMembers.triggeredAt)))
              .for("update");
            for (const participant of eligible) {
              if (!participant.thresholdTermsAcceptedAt || !participant.acceptedTermsSnapshot) continue;
              await tx.update(groupBuyMembers).set({ triggeredAt: new Date() }).where(eq(groupBuyMembers.id, participant.id));
              await tx.insert(groupBuyEvents).values({
                groupBuyId: input.groupId, actorUserId: ctx.user.id, eventType: "threshold_commitment_triggered",
                previousState: "open", newState: "committed", quantity: participant.quantity,
                terms: { participantUserId: participant.userId, acceptedTermsSnapshot: participant.acceptedTermsSnapshot },
                correlationId: `trigger-${participant.userId}-${input.idempotencyKey}`.slice(0, 100),
              });
              await tx.insert(userNotifications).values({
                userId: participant.userId, kind: "groupbuy_threshold_reached", title: "GroupBuy threshold reached",
                body: `The qualifying quantity threshold was reached for “${group.title}”. Review the group details and your accepted terms. No payment or fulfilment has occurred.`,
                groupBuyId: input.groupId, idempotencyKey: `group-threshold-${input.groupId}-${participant.userId}`,
              });
            }
          }
          await tx.update(groupBuys).set({
            currentQuantity: total,
            status: thresholdReached ? "committed" : total >= group.targetQuantity ? "target_reached" : "open",
          }).where(and(eq(groupBuys.id, input.groupId), eq(groupBuys.status, "open")));
          await tx.insert(groupBuyEvents).values({
            groupBuyId: input.groupId, actorUserId: ctx.user.id,
            eventType: !member ? (input.participation === "interest" ? "interest_joined" : "commitment_submitted") : "participation_changed",
            previousState: group.status, newState: thresholdReached ? "committed" : total >= group.targetQuantity ? "target_reached" : "open",
            quantity: input.quantity, terms: { participation: input.participation, previousCommittedQuantity: previous, newCommittedQuantity: next, thresholdTermsAccepted: input.participation === "committed", acceptedTermsSnapshot: input.participation === "committed" ? termsSnapshot : null },
            correlationId: input.idempotencyKey ?? null,
          });
          if (thresholdReached) await tx.insert(groupBuyEvents).values({ groupBuyId: input.groupId, actorUserId: ctx.user.id, eventType: "threshold_reached_and_committed", previousState: "open", newState: "committed", quantity: total, terms: { targetQuantity: group.targetQuantity, triggeredParticipantCount: true }, correlationId: `threshold-${input.groupId}` });
          return { success: true, replayed: false };
        });
      }),
    events: protectedProcedure.input(z.object({ groupId: z.number().int().positive() })).query(async ({ ctx, input }) => {
      const db = await dbOrFail();
      const [member] = await db.select({ id: groupBuyMembers.id }).from(groupBuyMembers)
        .where(and(eq(groupBuyMembers.groupBuyId, input.groupId), eq(groupBuyMembers.userId, ctx.user.id))).limit(1);
      if (!member) throw new Error("Only GroupBuy participants can view its event history.");
      // Per-participant event terms contain identities and accepted-term snapshots.
      // Expose only group-level lifecycle events and an explicit safe projection.
      return db.select({
        id: groupBuyEvents.id, eventType: groupBuyEvents.eventType,
        previousState: groupBuyEvents.previousState, newState: groupBuyEvents.newState,
        quantity: groupBuyEvents.quantity, createdAt: groupBuyEvents.createdAt,
      }).from(groupBuyEvents)
        .where(and(
          eq(groupBuyEvents.groupBuyId, input.groupId),
          inArray(groupBuyEvents.eventType, ["group_created", "threshold_reached_and_committed"]),
        ))
        .orderBy(groupBuyEvents.createdAt);
    }),
  }),
  notifications: router({
    mine: protectedProcedure.query(async ({ ctx }) => {
      const db = await dbOrFail();
      return db.select({
        id: userNotifications.id, kind: userNotifications.kind, title: userNotifications.title,
        body: userNotifications.body, groupBuyId: userNotifications.groupBuyId,
        readAt: userNotifications.readAt, createdAt: userNotifications.createdAt,
      }).from(userNotifications).where(eq(userNotifications.userId, ctx.user.id))
        .orderBy(desc(userNotifications.createdAt)).limit(100);
    }),
    markRead: protectedProcedure.input(z.object({
      notificationId: z.number().int().positive(), idempotencyKey: z.string().min(8).max(100),
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
      return db.transaction(async (tx) => {
        const [keyReplay] = await tx.select({ id: userNotifications.id }).from(userNotifications)
          .where(and(eq(userNotifications.userId, ctx.user.id), eq(userNotifications.readIdempotencyKey, input.idempotencyKey))).limit(1);
        if (keyReplay) {
          if (keyReplay.id !== input.notificationId) throw new Error("This idempotency key was already used for a different notification.");
          return { success: true, replayed: true };
        }
        const [notification] = await tx.select().from(userNotifications)
          .where(and(eq(userNotifications.id, input.notificationId), eq(userNotifications.userId, ctx.user.id))).limit(1).for("update");
        if (!notification) throw new Error("Notification not found.");
        if (notification.readAt) return { success: true, replayed: true };
        await tx.update(userNotifications).set({ readAt: new Date(), readIdempotencyKey: input.idempotencyKey })
          .where(and(eq(userNotifications.id, notification.id), eq(userNotifications.userId, ctx.user.id)));
        return { success: true, replayed: false };
      });
    }),
  }),
  quotations: router({
    mine: protectedProcedure.query(async ({ ctx }) => {
      const db = await dbOrFail();
      const rows = await db.select({ quotation: quotations, request: dealRequests, sellerName: users.name })
        .from(quotations).innerJoin(dealRequests, eq(quotations.dealRequestId, dealRequests.id))
        .innerJoin(users, eq(quotations.sellerUserId, users.id))
        .where(or(eq(quotations.sellerUserId, ctx.user.id), eq(dealRequests.buyerUserId, ctx.user.id)))
        .orderBy(desc(quotations.updatedAt)).limit(100);
      const acceptances = await db.select({ id: quotationAcceptances.id, quotationId: quotationAcceptances.quotationId, termsSnapshot: quotationAcceptances.termsSnapshot })
        .from(quotationAcceptances).where(inArray(quotationAcceptances.quotationId, rows.map(row => row.quotation.id)));
      return rows.map(row => {
        const isBuyer = row.request.buyerUserId === ctx.user.id;
        const acceptance = isBuyer ? acceptances.find(item => item.quotationId === row.quotation.id) : undefined;
        return {
          ...row,
          isBuyer,
          acceptance: acceptance ? { id: acceptance.id, termsSnapshot: acceptance.termsSnapshot } : null,
          request: isBuyer ? row.request : { ...row.request, targetPrice: null, maximumPrice: null },
        };
      });
    }),
    create: protectedProcedure.input(z.object({
      dealRequestId: z.number().int().positive(), unitPrice: money, quantity: z.number().int().positive().max(100000000),
      currency, deliveryDays: z.number().int().positive().max(3650).optional(), terms: text(1500),
      taxTreatment: z.enum(["inclusive", "exclusive", "not_applicable", "to_be_agreed"]).default("to_be_agreed"),
      deliveryCharge: z.number().nonnegative().max(999999999).optional(), deliveryLocation: text(255).optional(),
      deliveryDate: z.string().datetime().optional(), paymentTerms: text(1000).optional(),
      validUntil: z.string().datetime().optional(), conditions: z.string().trim().max(2000).default(""),
      supportingDocumentRefs: z.array(z.string().trim().min(1).max(500)).max(10).default([]),
      idempotencyKey: z.string().min(8).max(100),
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
      return db.transaction(async (tx) => {
        const [existing] = await tx.select({ id: quotations.id }).from(quotations)
          .where(and(eq(quotations.sellerUserId, ctx.user.id), eq(quotations.idempotencyKey, input.idempotencyKey))).limit(1);
        if (existing) return { success: true, quotationId: existing.id, replayed: true };
        const [request] = await tx.select().from(dealRequests)
          .where(eq(dealRequests.id, input.dealRequestId)).limit(1).for("update");
        if (!request || !["open", "in_negotiation"].includes(request.status)) throw new Error("This deal request is no longer open.");
        if (request.requiredBy && request.requiredBy <= new Date()) throw new Error("This deal request has expired.");
        if (request.buyerUserId === ctx.user.id) throw new Error("You cannot quote your own request.");
        if (request.visibility === "private") throw new Error("This buyer request is private.");
        if (request.visibility === "matched") {
          const [match] = await tx.select({ id: dealRequestMatches.id }).from(dealRequestMatches)
            .where(and(eq(dealRequestMatches.dealRequestId, request.id), eq(dealRequestMatches.supplierUserId, ctx.user.id))).limit(1);
          if (!match) throw new Error("This buyer request is not matched to your account.");
        }
        const validUntil = input.validUntil ? new Date(input.validUntil) : null;
        if (validUntil && validUntil <= new Date()) throw new Error("Quotation validity must end in the future.");
        const snapshot = {
          requestId: request.id, productDescription: request.description, specifications: request.description,
          quantity: input.quantity, unitPrice: input.unitPrice.toFixed(2), currency: input.currency,
          taxTreatment: input.taxTreatment, deliveryCharge: input.deliveryCharge?.toFixed(2) ?? null,
          deliveryLocation: input.deliveryLocation ?? `${request.city}, ${request.countryCode}`,
          deliveryDate: input.deliveryDate ?? null, deliveryScheduleDays: input.deliveryDays ?? null,
          paymentTerms: input.paymentTerms ?? "To be agreed", validity: validUntil?.toISOString() ?? null,
          conditions: input.conditions, supportingDocumentRefs: input.supportingDocumentRefs, otherTerms: input.terms,
        };
        const result = await tx.insert(quotations).values({
          dealRequestId: input.dealRequestId, sellerUserId: ctx.user.id, unitPrice: input.unitPrice.toFixed(2),
          quantity: input.quantity, currency: input.currency, deliveryDays: input.deliveryDays ?? null, terms: input.terms,
          validUntil, idempotencyKey: input.idempotencyKey ?? null, status: "pending",
        });
        const quotationId = Number(result[0].insertId);
        await tx.update(dealRequests).set({ status: "in_negotiation" }).where(eq(dealRequests.id, input.dealRequestId));
        await tx.insert(quotationVersions).values({ quotationId, versionNumber: 1, actorUserId: ctx.user.id, action: "initial", termsSnapshot: snapshot, idempotencyKey: input.idempotencyKey ?? null });
        await tx.insert(negotiationEvents).values({ quotationId, actorUserId: ctx.user.id, eventType: "message", message: input.terms, correlationId: input.idempotencyKey ?? null });
        return { success: true, quotationId, replayed: false };
      });
    }),
    versions: protectedProcedure.input(z.object({ quotationId: z.number().int().positive() })).query(async ({ ctx, input }) => {
      const { db } = await negotiationContext(input.quotationId, ctx.user.id);
      return db.select().from(quotationVersions).where(eq(quotationVersions.quotationId, input.quotationId)).orderBy(quotationVersions.versionNumber);
    }),
    events: protectedProcedure.input(z.object({ quotationId: z.number().int().positive() })).query(async ({ ctx, input }) => {
      const { db } = await negotiationContext(input.quotationId, ctx.user.id);
      return db.select({ event: negotiationEvents, actorName: users.name }).from(negotiationEvents)
        .leftJoin(users, eq(negotiationEvents.actorUserId, users.id))
        .where(eq(negotiationEvents.quotationId, input.quotationId)).orderBy(negotiationEvents.createdAt);
    }),
    sendMessage: protectedProcedure.input(z.object({ quotationId: z.number().int().positive(), message: text(2000), price: money.optional(), idempotencyKey: z.string().min(8).max(100) }))
      .mutation(async ({ ctx, input }) => {
        const db = await dbOrFail();
        return db.transaction(async (tx) => {
          const [quotation] = await tx.select().from(quotations).where(eq(quotations.id, input.quotationId)).limit(1).for("update");
          if (!quotation) throw new Error("Quotation not found.");
          const [request] = await tx.select().from(dealRequests).where(eq(dealRequests.id, quotation.dealRequestId)).limit(1);
          if (!request || (quotation.sellerUserId !== ctx.user.id && request.buyerUserId !== ctx.user.id)) throw new Error("You are not a participant in this negotiation.");
          if (["accepted", "rejected", "withdrawn"].includes(quotation.status)) throw new Error("This proposal is closed to new messages.");
          const [replay] = await tx.select({ id: negotiationEvents.id }).from(negotiationEvents)
            .where(and(eq(negotiationEvents.quotationId, input.quotationId), eq(negotiationEvents.actorUserId, ctx.user.id), eq(negotiationEvents.correlationId, input.idempotencyKey))).limit(1);
          if (replay) return { success: true, replayed: true };
          const [latestVersion] = await tx.select().from(quotationVersions).where(eq(quotationVersions.quotationId, input.quotationId)).orderBy(desc(quotationVersions.versionNumber)).limit(1);
          if (input.price) {
            const proposedTerms = {
              ...(latestVersion?.termsSnapshot ?? {}),
              unitPrice: input.price.toFixed(2),
              counterofferNote: input.message,
              proposerUserId: ctx.user.id,
            };
            const updated = await tx.update(quotations).set({ unitPrice: input.price.toFixed(2), status: "countered" })
              .where(and(eq(quotations.id, input.quotationId), inArray(quotations.status, ["pending", "countered"])));
            if (!Number(updated[0]?.affectedRows ?? 0)) throw new Error("This quotation changed while you were countering it. Refresh and try again.");
            await tx.insert(quotationVersions).values({ quotationId: input.quotationId, versionNumber: (latestVersion?.versionNumber ?? 0) + 1, actorUserId: ctx.user.id, action: "counteroffer", termsSnapshot: proposedTerms, idempotencyKey: input.idempotencyKey });
          }
          await tx.insert(negotiationEvents).values({
            quotationId: input.quotationId, actorUserId: ctx.user.id,
            eventType: input.price ? "counteroffer" : "message", message: input.message,
            price: input.price?.toFixed(2) ?? null,
            correlationId: input.idempotencyKey,
          });
          return { success: true, replayed: false };
        });
      }),
    requestHandoff: protectedProcedure.input(z.object({ quotationId: z.number().int().positive(), idempotencyKey: z.string().min(8).max(100) })).mutation(async ({ ctx, input }) => {
      const { db, quotation } = await negotiationContext(input.quotationId, ctx.user.id);
      if (["accepted", "rejected", "withdrawn"].includes(quotation.status)) throw new Error("This proposal is closed to new activity.");
      const [replay] = await db.select({ id: negotiationEvents.id }).from(negotiationEvents)
        .where(and(eq(negotiationEvents.quotationId, input.quotationId), eq(negotiationEvents.actorUserId, ctx.user.id), eq(negotiationEvents.correlationId, input.idempotencyKey))).limit(1);
      if (replay) return { success: true, replayed: true };
      await db.insert(negotiationEvents).values({
        quotationId: input.quotationId,
        actorUserId: ctx.user.id,
        eventType: "handoff",
        message: "A participant requested human Deal Desk assistance. Assignment is not connected in this MVP.",
        correlationId: input.idempotencyKey,
      });
      return { success: true, replayed: false };
    }),
    decide: protectedProcedure.input(z.object({ quotationId: z.number().int().positive(), decision: z.enum(["accepted", "rejected"]), idempotencyKey: z.string().min(8).max(100) }))
      .mutation(async ({ ctx, input }) => {
        const db = await dbOrFail();
        return db.transaction(async (tx) => {
          const [locator] = await tx.select({ dealRequestId: quotations.dealRequestId }).from(quotations).where(eq(quotations.id, input.quotationId)).limit(1);
          if (!locator) throw new Error("Quotation not found.");
          const [request] = await tx.select().from(dealRequests).where(eq(dealRequests.id, locator.dealRequestId)).limit(1).for("update");
          const [quotation] = await tx.select().from(quotations).where(eq(quotations.id, input.quotationId)).limit(1).for("update");
          if (!request || !quotation || quotation.dealRequestId !== request.id) throw new Error("Quotation or deal request no longer exists.");
          if (!request || request.buyerUserId !== ctx.user.id) throw new Error("Only the buyer who created this request can accept or reject the proposal.");
          const [replay] = await tx.select({ id: negotiationEvents.id }).from(negotiationEvents)
            .where(and(eq(negotiationEvents.quotationId, input.quotationId), eq(negotiationEvents.actorUserId, ctx.user.id), eq(negotiationEvents.correlationId, input.idempotencyKey))).limit(1);
          if (replay) return { success: true, replayed: true };
          if (!["pending", "countered"].includes(quotation.status)) throw new Error("This proposal is no longer available for a decision.");
          if (quotation.validUntil && quotation.validUntil <= new Date()) throw new Error("This quotation has expired and can no longer be accepted.");
          if (input.decision === "accepted") {
            if (request.requiredBy && request.requiredBy <= new Date()) throw new Error("This deal request has expired.");
            const [existingAcceptance] = await tx.select({ id: quotationAcceptances.id }).from(quotationAcceptances).where(eq(quotationAcceptances.dealRequestId, request.id)).limit(1).for("update");
            if (existingAcceptance) throw new Error("Another quotation for this request has already been accepted.");
          }
          const [latestVersion] = await tx.select().from(quotationVersions).where(eq(quotationVersions.quotationId, input.quotationId)).orderBy(desc(quotationVersions.versionNumber)).limit(1);
          if (input.decision === "accepted" && !latestVersion) throw new Error("This quotation has no auditable terms version and cannot be accepted.");
          const updated = await tx.update(quotations).set({ status: input.decision })
            .where(and(eq(quotations.id, input.quotationId), inArray(quotations.status, ["pending", "countered"])));
          if (!Number(updated[0]?.affectedRows ?? 0)) throw new Error("This proposal changed while you were deciding. Refresh and try again.");
          if (input.decision === "accepted" && latestVersion) {
            await tx.insert(quotationAcceptances).values({
              dealRequestId: request.id, quotationId: input.quotationId, quotationVersionId: latestVersion.id,
              buyerUserId: ctx.user.id, sellerUserId: quotation.sellerUserId,
              termsSnapshot: latestVersion.termsSnapshot, idempotencyKey: input.idempotencyKey,
            });
            await tx.update(dealRequests).set({ status: "fulfilled" }).where(eq(dealRequests.id, request.id));
            const competing = await tx.select({ id: quotations.id }).from(quotations)
              .where(and(eq(quotations.dealRequestId, request.id), ne(quotations.id, input.quotationId), inArray(quotations.status, ["pending", "countered"])))
              .for("update");
            for (const other of competing) {
              await tx.update(quotations).set({ status: "rejected" }).where(eq(quotations.id, other.id));
              await tx.insert(negotiationEvents).values({ quotationId: other.id, actorUserId: ctx.user.id, eventType: "rejected", message: "Closed because another quotation for this request was accepted.", correlationId: `closed-by-${input.idempotencyKey}`.slice(0, 100) });
            }
          }
          await tx.insert(negotiationEvents).values({ quotationId: input.quotationId, actorUserId: ctx.user.id, eventType: input.decision, message: input.decision === "accepted" ? "Buyer explicitly accepted this exact quotation version. Payment and fulfilment are not connected." : "Buyer rejected the proposal.", correlationId: input.idempotencyKey });
          return { success: true, replayed: false };
        });
      }),
    aiSuggestion: protectedProcedure.input(z.object({ quotationId: z.number().int().positive(), idempotencyKey: z.string().min(8).max(100) })).mutation(async ({ ctx, input }) => {
      const { db, quotation, request } = await negotiationContext(input.quotationId, ctx.user.id);
      if (["accepted", "rejected", "withdrawn"].includes(quotation.status)) throw new Error("This proposal is closed to new suggestions.");
      const [replay] = await db.select({ message: negotiationEvents.message }).from(negotiationEvents)
        .where(and(eq(negotiationEvents.quotationId, input.quotationId), eq(negotiationEvents.actorUserId, ctx.user.id), eq(negotiationEvents.correlationId, input.idempotencyKey))).limit(1);
      if (replay) return { suggestion: replay.message, replayed: true };
      if (!ENV.forgeApiUrl || !ENV.forgeApiKey) throw new Error("The AI suggestion service is not configured. You can continue the negotiation manually.");
      const response = await fetch(`${ENV.forgeApiUrl}/v1/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ENV.forgeApiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [
            { role: "system", content: "You are DUODEAL DealMaker, a commercial negotiation assistant. Produce one concise, non-binding message draft (max 80 words) for the authenticated participant to review. Never claim to send, accept, authorize, guarantee delivery or make a legally binding commitment. Do not invent terms or prices. Keep the tone constructive and mutual-value oriented." },
            { role: "user", content: `Current deal request: ${request.title}; ${request.quantity} units; location ${request.city}, ${request.countryCode}; request category ${request.category}. Current seller proposal: ${quotation.unitPrice} ${quotation.currency} per unit for ${quotation.quantity} units. Write a neutral message draft asking one useful clarification or proposing a next step. Do not include a price.` },
          ],
          max_tokens: 160,
        }),
      });
      const body = await response.json() as { error?: { message?: string }; choices?: { message?: { content?: string } }[] };
      if (!response.ok || body.error) throw new Error(body.error?.message ?? "AI suggestion is temporarily unavailable.");
      const suggestion = body.choices?.[0]?.message?.content?.trim().slice(0, 1000);
      if (!suggestion) throw new Error("No AI suggestion was returned. Please continue manually.");
      await db.insert(negotiationEvents).values({ quotationId: input.quotationId, actorUserId: ctx.user.id, eventType: "ai_suggestion", message: suggestion, correlationId: input.idempotencyKey });
      return { suggestion, replayed: false };
    }),
  }),
});
