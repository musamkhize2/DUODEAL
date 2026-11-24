import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import mysql from "mysql2/promise";
import { scopedCredentials, verifyScopedConnection } from "./env.mjs";

const migrationFile = new URL("../../drizzle/0002_phase2_idempotency_staging.sql", import.meta.url);
const journalFile = new URL("../../drizzle/meta/_journal.json", import.meta.url);
const sql = await readFile(migrationFile, "utf8");
const journal = JSON.parse(await readFile(journalFile, "utf8"));
const entry = journal.entries.find((item) => item.tag === "0002_phase2_idempotency_staging");
if (!entry) throw new Error("Phase 2 migration entry is missing from the local journal.");

const scoped = await scopedCredentials("staging");
await verifyScopedConnection("staging", scoped.url, scoped.user);
const connection = await mysql.createConnection(scoped.url);
const expectedTables = ["deal_request_events", "deal_request_matches", "group_buy_events", "quotation_acceptances", "quotation_versions"];
const expectedColumns = [
  ["deal_requests", "visibility"], ["deal_requests", "idempotency_key"],
  ["group_buys", "idempotency_key"], ["negotiation_events", "correlation_id"],
  ["quotations", "valid_until"], ["quotations", "idempotency_key"],
];
const expectedIndexes = [
  ["deal_request_matches", "deal_request_matches_request_supplier_unique"],
  ["group_buy_events", "group_buy_events_correlation_unique"],
  ["quotation_acceptances", "quotation_acceptances_idempotency_key_unique"],
  ["quotation_acceptances", "quotation_acceptances_request_unique"],
  ["quotation_acceptances", "quotation_acceptances_quote_unique"],
  ["quotation_versions", "quotation_versions_quote_number_unique"],
  ["quotation_versions", "quotation_versions_idempotency_unique"],
  ["deal_requests", "deal_requests_buyer_idempotency_unique"],
  ["group_buys", "group_buys_creator_idempotency_unique"],
  ["negotiation_events", "negotiation_events_correlation_unique"],
  ["quotations", "quotations_seller_idempotency_unique"],
];
const expectedForeignKeys = [
  "deal_request_events_deal_request_id_deal_requests_id_fk", "deal_request_events_actor_user_id_users_id_fk",
  "deal_request_matches_deal_request_id_deal_requests_id_fk", "deal_request_matches_supplier_user_id_users_id_fk",
  "deal_request_matches_created_by_user_id_users_id_fk", "group_buy_events_group_buy_id_group_buys_id_fk",
  "group_buy_events_actor_user_id_users_id_fk", "quotation_acceptances_deal_request_id_deal_requests_id_fk",
  "quotation_acceptances_quotation_id_quotations_id_fk", "qa_version_fk",
  "quotation_acceptances_buyer_user_id_users_id_fk", "quotation_acceptances_seller_user_id_users_id_fk",
  "quotation_versions_quotation_id_quotations_id_fk", "quotation_versions_actor_user_id_users_id_fk",
];

try {
  const [[identity]] = await connection.query("SELECT DATABASE() AS databaseName, CURRENT_USER() AS authenticatedUser");
  if (identity.databaseName !== scoped.database || !String(identity.authenticatedUser).startsWith(`${scoped.user}@`)) {
    throw new Error("Staging identity changed; refusing migration reconciliation.");
  }
  const [[migrationCount]] = await connection.query("SELECT COUNT(*) AS n FROM __drizzle_migrations WHERE created_at = ?", [entry.when]);
  if (Number(migrationCount.n) > 0) {
    const [[existing]] = await connection.query("SELECT hash FROM __drizzle_migrations WHERE created_at = ? LIMIT 1", [entry.when]);
    if (existing.hash !== createHash("sha256").update(sql).digest("hex")) throw new Error("A conflicting migration record exists at the Phase 2 timestamp.");
    console.log("Phase 2 migration is already recorded in staging.");
    process.exit(0);
  }
  const [tables] = await connection.query("SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()");
  const tableSet = new Set(tables.map((row) => row.table_name));
  const missingTables = expectedTables.filter((name) => !tableSet.has(name));
  const [columns] = await connection.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = DATABASE()");
  const columnSet = new Set(columns.map((row) => `${row.table_name}.${row.column_name}`));
  const missingColumns = expectedColumns.filter(([table, column]) => !columnSet.has(`${table}.${column}`));
  const [indexes] = await connection.query("SELECT table_name, index_name FROM information_schema.statistics WHERE table_schema = DATABASE() GROUP BY table_name, index_name");
  const indexSet = new Set(indexes.map((row) => `${row.table_name}.${row.index_name}`));
  const missingIndexes = expectedIndexes.filter(([table, name]) => !indexSet.has(`${table}.${name}`));
  const [foreignKeys] = await connection.query("SELECT constraint_name FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND constraint_type = 'FOREIGN KEY'");
  const foreignKeySet = new Set(foreignKeys.map((row) => row.constraint_name));
  const migrationStatements = sql.split(/--> statement-breakpoint/).map((statement) => statement.trim()).filter(Boolean);
  for (const statement of migrationStatements) {
    if (!/^ALTER TABLE `[^`]+` ADD CONSTRAINT `[^`]+` FOREIGN KEY /i.test(statement)) continue;
    const name = statement.match(/^ALTER TABLE `[^`]+` ADD CONSTRAINT `([^`]+)`/i)?.[1];
    if (name && expectedForeignKeys.includes(name) && !foreignKeySet.has(name)) {
      await connection.query(statement);
      foreignKeySet.add(name);
      console.log(`Applied missing migration FK ${name} in staging.`);
    }
  }
  const missingForeignKeys = expectedForeignKeys.filter((name) => !foreignKeySet.has(name));
  const missing = { missingTables, missingColumns, missingIndexes, missingForeignKeys };
  if (Object.values(missing).some((items) => items.length)) {
    throw new Error(`Staging DDL is incomplete; refusing to mark migration applied: ${JSON.stringify(missing)}`);
  }
  const [[later]] = await connection.query("SELECT COUNT(*) AS n FROM __drizzle_migrations WHERE created_at > ?", [entry.when]);
  if (Number(later.n) > 0) throw new Error("A later migration is already recorded; refusing to insert out of order.");
  const hash = createHash("sha256").update(sql).digest("hex");
  await connection.query("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)", [hash, entry.when]);
  console.log(`Reconciled migration journal in verified staging database ${identity.databaseName}; all Phase 2 DDL objects were verified before the record was inserted.`);
} finally {
  await connection.end();
}
