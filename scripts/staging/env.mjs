import { createHmac } from "node:crypto";
import mysql from "mysql2/promise";

const suffix = "k6zi5epm";
const projectId = process.env.MANUS_PROJECT_ID || "duodeal-project";

export const ENVIRONMENTS = Object.freeze({
  development: Object.freeze({
    database: `duodeal_development_${suffix}`,
    user: `dddev_${suffix}`,
  }),
  staging: Object.freeze({
    database: `duodeal_staging_${suffix}`,
    user: `ddstg_${suffix}`,
  }),
});

function parseAdminUrl(adminUrl = process.env.DATABASE_URL) {
  if (!adminUrl) throw new Error("The managed database URL is unavailable.");
  const url = new URL(adminUrl);
  const password = decodeURIComponent(url.password);
  const productionDatabase = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!url.username || !password || !productionDatabase) {
    throw new Error("The managed database URL is missing required connection fields.");
  }
  return { url, password, productionDatabase };
}

async function managedUsernamePrefix(adminUrl) {
  const connection = await mysql.createConnection(adminUrl);
  try {
    const [[identity]] = await connection.query("SELECT CURRENT_USER() AS authenticatedUser");
    const account = String(identity.authenticatedUser || "").split("@")[0];
    const separator = account.indexOf(".");
    if (separator < 1) throw new Error("Could not verify the managed MySQL username namespace.");
    return `${account.slice(0, separator)}.`;
  } finally {
    await connection.end();
  }
}

export async function scopedCredentials(environment, adminUrl) {
  const target = ENVIRONMENTS[environment];
  if (!target) throw new Error("Database environment must be exactly development or staging.");
  const connectionUrl = adminUrl || process.env.DATABASE_URL;
  const { url, password: adminPassword, productionDatabase } = parseAdminUrl(connectionUrl);
  if (productionDatabase === target.database) {
    throw new Error("Refusing to use the production database as an isolated environment.");
  }
  const prefix = await managedUsernamePrefix(connectionUrl);
  const distinctPassword = createHmac("sha256", Buffer.from(adminPassword, "utf8"))
    .update(`DUODEAL:${projectId}:${environment}:mysql-user:v2`, "utf8")
    .digest("base64url");
  const user = `${prefix}${target.user}`;
  const scopedUrl = new URL(url.toString());
  scopedUrl.username = user;
  scopedUrl.password = distinctPassword;
  scopedUrl.pathname = `/${target.database}`;
  return {
    database: target.database,
    user,
    password: distinctPassword,
    url: scopedUrl.toString(),
    productionDatabase,
  };
}

export async function verifyScopedConnection(environment, connectionUrl, expectedUser) {
  const target = ENVIRONMENTS[environment];
  if (!target) throw new Error("Unknown database environment.");
  const connection = await mysql.createConnection(connectionUrl);
  try {
    const [[identity]] = await connection.query(
      "SELECT DATABASE() AS databaseName, CURRENT_USER() AS authenticatedUser",
    );
    if (identity.databaseName !== target.database) {
      throw new Error("Connected database did not match the isolated environment.");
    }
    const authenticatedUser = String(identity.authenticatedUser || "");
    if (!authenticatedUser.startsWith(`${expectedUser}@`)) {
      throw new Error("Connected MySQL identity did not match the restricted environment user.");
    }
    const [grantRows] = await connection.query("SHOW GRANTS");
    const grants = grantRows.map((row) => String(Object.values(row).join(" ")).toUpperCase());
    const targetGrant = `ON \`${target.database.toUpperCase()}\`.*`;
    const hasTargetGrant = grants.some((grant) =>
      grant.includes(targetGrant) && grant.includes("ALL PRIVILEGES"),
    );
    const hasUnexpectedBroadGrant = grants.some((grant) =>
      grant.includes("ALL PRIVILEGES ON *.*") || grant.includes("GRANT OPTION"),
    );
    if (!hasTargetGrant || hasUnexpectedBroadGrant) {
      throw new Error("Database privileges are broader than the isolated environment permits.");
    }
    return { database: identity.databaseName, user: authenticatedUser };
  } finally {
    await connection.end();
  }
}
