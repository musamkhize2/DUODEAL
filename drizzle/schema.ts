import {
  decimal,
  foreignKey,
  int,
  index,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const merchantProfiles = mysqlTable("merchant_profiles", {
  id: int("id").autoincrement().primaryKey(),
  ownerUserId: int("owner_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  idempotencyKey: varchar("idempotency_key", { length: 100 }),
  businessName: varchar("business_name", { length: 180 }).notNull(),
  businessType: varchar("business_type", { length: 80 }).notNull(),
  countryCode: varchar("country_code", { length: 2 }).notNull().default("ZA"),
  city: varchar("city", { length: 120 }).notNull(),
  verificationStatus: mysqlEnum("verification_status", ["pending", "approved", "rejected"]).notNull().default("pending"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => [
  uniqueIndex("merchant_profiles_owner_unique").on(table.ownerUserId),
  uniqueIndex("merchant_profiles_owner_idempotency_unique").on(table.ownerUserId, table.idempotencyKey),
]);

export const listings = mysqlTable("listings", {
  id: int("id").autoincrement().primaryKey(),
  sellerUserId: int("seller_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  idempotencyKey: varchar("idempotency_key", { length: 100 }),
  merchantProfileId: int("merchant_profile_id").references(() => merchantProfiles.id, { onDelete: "set null" }),
  title: varchar("title", { length: 180 }).notNull(),
  description: text("description").notNull(),
  category: varchar("category", { length: 80 }).notNull(),
  price: decimal("price", { precision: 12, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("ZAR"),
  quantityAvailable: int("quantity_available").notNull(),
  minimumOrder: int("minimum_order").notNull().default(1),
  countryCode: varchar("country_code", { length: 2 }).notNull().default("ZA"),
  city: varchar("city", { length: 120 }).notNull(),
  deliveryTerms: text("delivery_terms"),
  expiresAt: timestamp("expires_at"),
  status: mysqlEnum("status", ["draft", "published", "closed"]).notNull().default("published"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => [uniqueIndex("listings_seller_idempotency_unique").on(table.sellerUserId, table.idempotencyKey)]);

export const dealRequests = mysqlTable("deal_requests", {
  id: int("id").autoincrement().primaryKey(),
  buyerUserId: int("buyer_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 180 }).notNull(),
  description: text("description").notNull(),
  category: varchar("category", { length: 80 }).notNull(),
  quantity: int("quantity").notNull(),
  targetPrice: decimal("target_price", { precision: 12, scale: 2 }),
  maximumPrice: decimal("maximum_price", { precision: 12, scale: 2 }),
  currency: varchar("currency", { length: 3 }).notNull().default("ZAR"),
  countryCode: varchar("country_code", { length: 2 }).notNull().default("ZA"),
  city: varchar("city", { length: 120 }).notNull(),
  deliveryRequirements: text("delivery_requirements"),
  requiredBy: timestamp("required_by"),
  allowsGroupPurchase: int("allows_group_purchase").notNull().default(0),
  visibility: mysqlEnum("visibility", ["private", "matched", "public"]).notNull().default("private"),
  idempotencyKey: varchar("idempotency_key", { length: 100 }),
  status: mysqlEnum("status", ["open", "in_negotiation", "fulfilled", "closed"]).notNull().default("open"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => [uniqueIndex("deal_requests_buyer_idempotency_unique").on(table.buyerUserId, table.idempotencyKey)]);

export const dealRequestMatches = mysqlTable("deal_request_matches", {
  id: int("id").autoincrement().primaryKey(),
  dealRequestId: int("deal_request_id").notNull().references(() => dealRequests.id, { onDelete: "cascade" }),
  supplierUserId: int("supplier_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdByUserId: int("created_by_user_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [uniqueIndex("deal_request_matches_request_supplier_unique").on(table.dealRequestId, table.supplierUserId)]);

export const dealRequestEvents = mysqlTable("deal_request_events", {
  id: int("id").autoincrement().primaryKey(),
  dealRequestId: int("deal_request_id").notNull().references(() => dealRequests.id, { onDelete: "cascade" }),
  actorUserId: int("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  eventType: varchar("event_type", { length: 64 }).notNull(),
  visibility: mysqlEnum("visibility", ["private", "matched", "public"]),
  correlationId: varchar("correlation_id", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [uniqueIndex("deal_request_events_correlation_unique").on(table.dealRequestId, table.actorUserId, table.correlationId)]);

export const groupBuys = mysqlTable("group_buys", {
  id: int("id").autoincrement().primaryKey(),
  creatorUserId: int("creator_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  listingId: int("listing_id").references(() => listings.id, { onDelete: "set null" }),
  title: varchar("title", { length: 180 }).notNull(),
  description: text("description").notNull(),
  category: varchar("category", { length: 80 }).notNull(),
  targetQuantity: int("target_quantity").notNull(),
  currentQuantity: int("current_quantity").notNull().default(0),
  unitPrice: decimal("unit_price", { precision: 12, scale: 2 }).notNull(),
  targetUnitPrice: decimal("target_unit_price", { precision: 12, scale: 2 }),
  currency: varchar("currency", { length: 3 }).notNull().default("ZAR"),
  countryCode: varchar("country_code", { length: 2 }).notNull().default("ZA"),
  city: varchar("city", { length: 120 }).notNull(),
  deliveryTerms: text("delivery_terms"),
  additionalCharges: text("additional_charges"),
  cancellationTerms: text("cancellation_terms"),
  postThresholdTerms: text("post_threshold_terms"),
  commitmentDeadline: timestamp("commitment_deadline").notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 100 }),
  status: mysqlEnum("status", ["open", "target_reached", "committed", "fulfilment_pending", "completed", "expired", "cancelled", "failed", "closed"]).notNull().default("open"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [uniqueIndex("group_buys_creator_idempotency_unique").on(table.creatorUserId, table.idempotencyKey)]);

export const groupBuyMembers = mysqlTable("group_buy_members", {
  id: int("id").autoincrement().primaryKey(),
  groupBuyId: int("group_buy_id").notNull().references(() => groupBuys.id, { onDelete: "cascade" }),
  userId: int("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  quantity: int("quantity").notNull(),
  participation: mysqlEnum("participation", ["interest", "committed", "withdrawn"]).notNull().default("interest"),
  thresholdTermsAcceptedAt: timestamp("threshold_terms_accepted_at"),
  acceptedTermsSnapshot: json("accepted_terms_snapshot").$type<Record<string, unknown> | null>(),
  triggeredAt: timestamp("triggered_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [uniqueIndex("group_buy_members_group_user_unique").on(table.groupBuyId, table.userId)]);

export const groupBuyEvents = mysqlTable("group_buy_events", {
  id: int("id").autoincrement().primaryKey(),
  groupBuyId: int("group_buy_id").notNull().references(() => groupBuys.id, { onDelete: "cascade" }),
  actorUserId: int("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  eventType: varchar("event_type", { length: 64 }).notNull(),
  previousState: varchar("previous_state", { length: 32 }),
  newState: varchar("new_state", { length: 32 }),
  quantity: int("quantity"),
  terms: json("terms").$type<Record<string, unknown> | null>(),
  correlationId: varchar("correlation_id", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [uniqueIndex("group_buy_events_correlation_unique").on(table.groupBuyId, table.actorUserId, table.correlationId)]);

export const userNotifications = mysqlTable("user_notifications", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: mysqlEnum("kind", ["groupbuy_threshold_reached"]).notNull(),
  title: varchar("title", { length: 160 }).notNull(),
  body: text("body").notNull(),
  groupBuyId: int("group_buy_id").notNull().references(() => groupBuys.id, { onDelete: "cascade" }),
  idempotencyKey: varchar("idempotency_key", { length: 100 }).notNull(),
  readAt: timestamp("read_at"),
  readIdempotencyKey: varchar("read_idempotency_key", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("user_notifications_recipient_event_unique").on(table.userId, table.idempotencyKey),
  uniqueIndex("user_notifications_read_key_unique").on(table.userId, table.readIdempotencyKey),
  index("user_notifications_recipient_created_idx").on(table.userId, table.createdAt),
]);

export const quotations = mysqlTable("quotations", {
  id: int("id").autoincrement().primaryKey(),
  dealRequestId: int("deal_request_id").notNull().references(() => dealRequests.id, { onDelete: "cascade" }),
  sellerUserId: int("seller_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  unitPrice: decimal("unit_price", { precision: 12, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("ZAR"),
  quantity: int("quantity").notNull(),
  deliveryDays: int("delivery_days"),
  terms: text("terms").notNull(),
  validUntil: timestamp("valid_until"),
  idempotencyKey: varchar("idempotency_key", { length: 100 }),
  status: mysqlEnum("status", ["pending", "countered", "accepted", "rejected", "withdrawn"]).notNull().default("pending"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => [uniqueIndex("quotations_seller_idempotency_unique").on(table.sellerUserId, table.idempotencyKey)]);

export const quotationVersions = mysqlTable("quotation_versions", {
  id: int("id").autoincrement().primaryKey(),
  quotationId: int("quotation_id").notNull().references(() => quotations.id, { onDelete: "cascade" }),
  versionNumber: int("version_number").notNull(),
  actorUserId: int("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  action: mysqlEnum("action", ["initial", "counteroffer", "renewal"]).notNull(),
  termsSnapshot: json("terms_snapshot").$type<Record<string, unknown>>().notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("quotation_versions_quote_number_unique").on(table.quotationId, table.versionNumber),
  uniqueIndex("quotation_versions_idempotency_unique").on(table.quotationId, table.idempotencyKey),
]);

export const quotationAcceptances = mysqlTable("quotation_acceptances", {
  id: int("id").autoincrement().primaryKey(),
  dealRequestId: int("deal_request_id").notNull().references(() => dealRequests.id),
  quotationId: int("quotation_id").notNull().references(() => quotations.id),
  quotationVersionId: int("quotation_version_id").notNull(),
  buyerUserId: int("buyer_user_id").notNull().references(() => users.id),
  sellerUserId: int("seller_user_id").notNull().references(() => users.id),
  termsSnapshot: json("terms_snapshot").$type<Record<string, unknown>>().notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 100 }).notNull().unique(),
  acceptedAt: timestamp("accepted_at").defaultNow().notNull(),
}, (table) => [
  foreignKey({ name: "qa_version_fk", columns: [table.quotationVersionId], foreignColumns: [quotationVersions.id] }),
  uniqueIndex("quotation_acceptances_request_unique").on(table.dealRequestId),
  uniqueIndex("quotation_acceptances_quote_unique").on(table.quotationId),
]);

export const negotiationEvents = mysqlTable("negotiation_events", {
  id: int("id").autoincrement().primaryKey(),
  quotationId: int("quotation_id").notNull().references(() => quotations.id, { onDelete: "cascade" }),
  actorUserId: int("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  eventType: mysqlEnum("event_type", ["message", "counteroffer", "ai_suggestion", "accepted", "rejected", "handoff"]).notNull(),
  message: text("message").notNull(),
  price: decimal("price", { precision: 12, scale: 2 }),
  correlationId: varchar("correlation_id", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [uniqueIndex("negotiation_events_correlation_unique").on(table.quotationId, table.actorUserId, table.correlationId)]);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const paypalPayments = mysqlTable("paypal_payments", {
  id: varchar("id", { length: 36 }).primaryKey(),
  acceptanceId: int("acceptance_id").notNull().references(() => quotationAcceptances.id),
  buyerUserId: int("buyer_user_id").notNull().references(() => users.id),
  providerOrderId: varchar("provider_order_id", { length: 32 }).unique(),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  currency: varchar("currency", { length: 3 }).notNull(),
  status: mysqlEnum("status", ["creating", "created", "approved", "completed", "failed"]).notNull().default("creating"),
  consentAt: timestamp("consent_at").notNull(),
  capturedAt: timestamp("captured_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => [uniqueIndex("paypal_payment_acceptance_unique").on(table.acceptanceId), uniqueIndex("paypal_payment_order_unique").on(table.providerOrderId)]);

export const paypalWebhookEvents = mysqlTable("paypal_webhook_events", {
  eventId: varchar("event_id", { length: 64 }).primaryKey(),
  eventType: varchar("event_type", { length: 120 }).notNull(),
  processedAt: timestamp("processed_at").defaultNow().notNull(),
});
