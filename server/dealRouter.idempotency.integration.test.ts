import { randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { getDb } from "./db";
import { dealRequests, users } from "../drizzle/schema";
import { ENVIRONMENTS } from "../scripts/staging/env.mjs";

const enabled = process.env.DUODEAL_DATABASE_ENV === "staging"
  && process.env.DATABASE_URL?.length > 0;

describe.skipIf(!enabled)("staging integration: request idempotency", () => {
  let userId: number;
  let user: typeof users.$inferSelect;
  let requestId: number | undefined;
  let idempotencyKey: string;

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
});
