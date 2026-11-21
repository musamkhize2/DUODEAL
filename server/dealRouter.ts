import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  dealRequests,
  groupBuyMembers,
  groupBuys,
  listings,
  merchantProfiles,
  negotiationEvents,
  quotations,
  users,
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
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
      const [existing] = await db.select({ id: merchantProfiles.id }).from(merchantProfiles)
        .where(eq(merchantProfiles.ownerUserId, ctx.user.id)).limit(1);
      if (existing) throw new Error("A merchant profile already exists for this account.");
      await db.insert(merchantProfiles).values({ ...input, ownerUserId: ctx.user.id, verificationStatus: "pending" });
      return { success: true };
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
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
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
      return { success: true };
    }),
    mine: protectedProcedure.query(async ({ ctx }) => {
      const db = await dbOrFail();
      return db.select().from(listings).where(eq(listings.sellerUserId, ctx.user.id)).orderBy(desc(listings.createdAt));
    }),
  }),
  requests: router({
    openForSellers: publicProcedure.query(async () => {
      const db = await dbOrFail();
      return db.select({
        id: dealRequests.id, title: dealRequests.title, description: dealRequests.description,
        category: dealRequests.category, quantity: dealRequests.quantity, currency: dealRequests.currency,
        countryCode: dealRequests.countryCode, city: dealRequests.city, deliveryRequirements: dealRequests.deliveryRequirements,
        requiredBy: dealRequests.requiredBy, allowsGroupPurchase: dealRequests.allowsGroupPurchase,
        createdAt: dealRequests.createdAt,
      }).from(dealRequests).where(eq(dealRequests.status, "open")).orderBy(desc(dealRequests.createdAt)).limit(100);
    }),
    create: protectedProcedure.input(z.object({
      title: text(180), description: text(), category: z.enum(categories), quantity: z.number().int().positive().max(100000000),
      targetPrice: money.optional(), maximumPrice: money.optional(), currency, countryCode, city: text(120),
      deliveryRequirements: z.string().trim().max(1500).default(""), requiredBy: z.string().datetime().optional(),
      allowsGroupPurchase: z.boolean().default(false),
    }).superRefine((input, ctx) => {
      if (input.targetPrice && input.maximumPrice && input.targetPrice > input.maximumPrice) {
        ctx.addIssue({ code: "custom", message: "Target price cannot exceed your maximum authorized price.", path: ["targetPrice"] });
      }
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
      await db.insert(dealRequests).values({
        ...input, buyerUserId: ctx.user.id,
        targetPrice: input.targetPrice?.toFixed(2) ?? null,
        maximumPrice: input.maximumPrice?.toFixed(2) ?? null,
        requiredBy: input.requiredBy ? new Date(input.requiredBy) : null,
        allowsGroupPurchase: input.allowsGroupPurchase ? 1 : 0,
        status: "open",
      });
      return { success: true };
    }),
    mine: protectedProcedure.query(async ({ ctx }) => {
      const db = await dbOrFail();
      return db.select().from(dealRequests).where(eq(dealRequests.buyerUserId, ctx.user.id)).orderBy(desc(dealRequests.createdAt));
    }),
  }),
  groups: router({
    browse: publicProcedure.query(async () => {
      const db = await dbOrFail();
      const groups = await db.select().from(groupBuys).where(inArray(groupBuys.status, ["open", "target_reached"])).orderBy(desc(groupBuys.createdAt)).limit(100);
      if (!groups.length) return [];
      const members = await db.select({ groupBuyId: groupBuyMembers.groupBuyId, participation: groupBuyMembers.participation })
        .from(groupBuyMembers).where(inArray(groupBuyMembers.groupBuyId, groups.map(group => group.id)));
      return groups.map(group => ({
        ...group,
        status: group.commitmentDeadline <= new Date() ? "closed" as const : group.status,
        interestedCount: members.filter(member => member.groupBuyId === group.id && member.participation === "interest").length,
        committedCount: members.filter(member => member.groupBuyId === group.id && member.participation === "committed").length,
      }));
    }),
    create: protectedProcedure.input(z.object({
      title: text(180), description: text(), category: z.enum(categories), targetQuantity: z.number().int().min(2).max(10000000),
      unitPrice: money, targetUnitPrice: money.optional(), currency, countryCode, city: text(120),
      commitmentDeadline: z.string().datetime(),
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
      const deadline = new Date(input.commitmentDeadline);
      if (deadline <= new Date()) throw new Error("The commitment deadline must be in the future.");
      const result = await db.insert(groupBuys).values({
        ...input, creatorUserId: ctx.user.id,
        unitPrice: input.unitPrice.toFixed(2), targetUnitPrice: input.targetUnitPrice?.toFixed(2) ?? null,
        commitmentDeadline: deadline, currentQuantity: 0, status: "open",
      });
      const groupId = Number(result[0].insertId);
      await db.insert(groupBuyMembers).values({ groupBuyId: groupId, userId: ctx.user.id, quantity: 0, participation: "interest" });
      return { success: true };
    }),
    join: protectedProcedure.input(z.object({ groupId: z.number().int().positive(), quantity: z.number().int().positive().max(1000000), participation: z.enum(["interest", "committed"]) }))
      .mutation(async ({ ctx, input }) => {
        const db = await dbOrFail();
        const [group] = await db.select().from(groupBuys).where(eq(groupBuys.id, input.groupId)).limit(1);
        if (!group || group.status !== "open" || group.commitmentDeadline <= new Date()) throw new Error("This group purchase is no longer accepting participants.");
        const [member] = await db.select().from(groupBuyMembers).where(and(eq(groupBuyMembers.groupBuyId, input.groupId), eq(groupBuyMembers.userId, ctx.user.id))).limit(1);
        if (group.creatorUserId === ctx.user.id && input.quantity > 0 && !member) throw new Error("The creator is already listed as a participant.");
        const previous = member?.participation === "committed" ? member.quantity : 0;
        const next = input.participation === "committed" ? input.quantity : 0;
        const delta = next - previous;
        if (member) {
          await db.update(groupBuyMembers).set({ quantity: input.quantity, participation: input.participation })
            .where(eq(groupBuyMembers.id, member.id));
        } else {
          await db.insert(groupBuyMembers).values({ groupBuyId: input.groupId, userId: ctx.user.id, quantity: input.quantity, participation: input.participation });
        }
        await db.update(groupBuys).set({
          currentQuantity: sql`GREATEST(0, ${groupBuys.currentQuantity} + ${delta})`,
          status: sql`CASE WHEN GREATEST(0, ${groupBuys.currentQuantity} + ${delta}) >= ${groupBuys.targetQuantity} THEN 'target_reached' ELSE 'open' END`,
        }).where(eq(groupBuys.id, input.groupId));
        return { success: true };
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
      return rows.map(row => {
        const isBuyer = row.request.buyerUserId === ctx.user.id;
        return {
          ...row,
          isBuyer,
          request: isBuyer ? row.request : { ...row.request, targetPrice: null, maximumPrice: null },
        };
      });
    }),
    create: protectedProcedure.input(z.object({
      dealRequestId: z.number().int().positive(), unitPrice: money, quantity: z.number().int().positive().max(100000000),
      currency, deliveryDays: z.number().int().positive().max(3650).optional(), terms: text(1500),
    })).mutation(async ({ ctx, input }) => {
      const db = await dbOrFail();
      const [request] = await db.select().from(dealRequests).where(eq(dealRequests.id, input.dealRequestId)).limit(1);
      if (!request || request.status !== "open") throw new Error("This deal request is no longer open.");
      if (request.buyerUserId === ctx.user.id) throw new Error("You cannot quote your own request.");
      const result = await db.insert(quotations).values({
        ...input, sellerUserId: ctx.user.id, unitPrice: input.unitPrice.toFixed(2), status: "pending",
      });
      await db.update(dealRequests).set({ status: "in_negotiation" }).where(eq(dealRequests.id, input.dealRequestId));
      await db.insert(negotiationEvents).values({ quotationId: Number(result[0].insertId), actorUserId: ctx.user.id, eventType: "message", message: input.terms });
      return { success: true };
    }),
    events: protectedProcedure.input(z.object({ quotationId: z.number().int().positive() })).query(async ({ ctx, input }) => {
      const { db } = await negotiationContext(input.quotationId, ctx.user.id);
      return db.select({ event: negotiationEvents, actorName: users.name }).from(negotiationEvents)
        .leftJoin(users, eq(negotiationEvents.actorUserId, users.id))
        .where(eq(negotiationEvents.quotationId, input.quotationId)).orderBy(negotiationEvents.createdAt);
    }),
    sendMessage: protectedProcedure.input(z.object({ quotationId: z.number().int().positive(), message: text(2000), price: money.optional() }))
      .mutation(async ({ ctx, input }) => {
        const { db, quotation } = await negotiationContext(input.quotationId, ctx.user.id);
        if (["accepted", "rejected", "withdrawn"].includes(quotation.status)) throw new Error("This proposal is closed to new messages.");
        await db.insert(negotiationEvents).values({
          quotationId: input.quotationId, actorUserId: ctx.user.id,
          eventType: input.price ? "counteroffer" : "message", message: input.message,
          price: input.price?.toFixed(2) ?? null,
        });
        if (input.price) await db.update(quotations).set({ unitPrice: input.price.toFixed(2), status: "countered" }).where(eq(quotations.id, input.quotationId));
        return { success: true };
      }),
    requestHandoff: protectedProcedure.input(z.object({ quotationId: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
      const { db, quotation } = await negotiationContext(input.quotationId, ctx.user.id);
      if (["accepted", "rejected", "withdrawn"].includes(quotation.status)) throw new Error("This proposal is closed to new activity.");
      await db.insert(negotiationEvents).values({
        quotationId: input.quotationId,
        actorUserId: ctx.user.id,
        eventType: "handoff",
        message: "A participant requested human Deal Desk assistance. Assignment is not connected in this MVP.",
      });
      return { success: true };
    }),
    decide: protectedProcedure.input(z.object({ quotationId: z.number().int().positive(), decision: z.enum(["accepted", "rejected"]) }))
      .mutation(async ({ ctx, input }) => {
        const { db, quotation, request } = await negotiationContext(input.quotationId, ctx.user.id);
        if (request.buyerUserId !== ctx.user.id) throw new Error("Only the buyer who created this request can accept or reject the proposal.");
        if (!["pending", "countered"].includes(quotation.status)) throw new Error("This proposal is no longer available for a decision.");
        await db.update(quotations).set({ status: input.decision }).where(eq(quotations.id, input.quotationId));
        await db.insert(negotiationEvents).values({ quotationId: input.quotationId, actorUserId: ctx.user.id, eventType: input.decision, message: input.decision === "accepted" ? "Buyer explicitly accepted the proposal. Payment and fulfilment are not connected." : "Buyer rejected the proposal." });
        return { success: true };
      }),
    aiSuggestion: protectedProcedure.input(z.object({ quotationId: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
      const { db, quotation, request } = await negotiationContext(input.quotationId, ctx.user.id);
      if (["accepted", "rejected", "withdrawn"].includes(quotation.status)) throw new Error("This proposal is closed to new suggestions.");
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
      await db.insert(negotiationEvents).values({ quotationId: input.quotationId, actorUserId: ctx.user.id, eventType: "ai_suggestion", message: suggestion });
      return { suggestion };
    }),
  }),
});
