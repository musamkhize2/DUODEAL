import mysql from "mysql2/promise";
import { ENVIRONMENTS, scopedCredentials, verifyScopedConnection } from "./env.mjs";

const adminUrl = process.env.DATABASE_URL;
if (!adminUrl) throw new Error("Managed database URL is unavailable.");
const productionDatabase = decodeURIComponent(new URL(adminUrl).pathname.replace(/^\//, ""));
if (Object.values(ENVIRONMENTS).some(({ database }) => database === productionDatabase)) {
  throw new Error("Refusing to provision an isolated schema over the production database.");
}

let connection;
try {
  connection = await mysql.createConnection(adminUrl);
  const scoped = await Promise.all(
    Object.keys(ENVIRONMENTS).map(async (environment) => [environment, await scopedCredentials(environment, adminUrl)]),
  );
  const [databaseRows] = await connection.query("SHOW DATABASES");
  const existingDatabases = new Set(databaseRows.map((row) => String(Object.values(row)[0])));
  const names = scoped.map(([, credentials]) => credentials);
  const [userRows] = await connection.execute(
    "SELECT User, Host FROM mysql.user WHERE User IN (?, ?)",
    names.map(({ user }) => user),
  );
  const existingUsers = new Set(userRows.map((row) => `${row.User}@${row.Host}`));
  const dbExists = names.map(({ database }) => existingDatabases.has(database));
  const userExists = names.map(({ user }) => existingUsers.has(`${user}@%`));
  const allExist = dbExists.every(Boolean) && userExists.every(Boolean);

  if (allExist) {
    await connection.end();
    connection = undefined;
    for (const [environment, credentials] of scoped) {
      await verifyScopedConnection(environment, credentials.url, credentials.user);
    }
    console.log("Isolated development and staging databases already exist and passed identity/privilege checks; no changes made.");
  } else {
    if (userExists.some(Boolean)) {
      throw new Error("A partial user/database state exists; refusing to modify it.");
    }
    for (let i = 0; i < names.length; i++) {
      if (!dbExists[i]) continue;
      const [[row]] = await connection.execute(
        "SELECT COUNT(*) AS tableCount FROM information_schema.tables WHERE table_schema = ?",
        [names[i].database],
      );
      if (Number(row.tableCount) !== 0) {
        throw new Error("A target database already contains tables; refusing to use or alter it.");
      }
    }
    for (let i = 0; i < names.length; i++) {
      const { database, user, password } = names[i];
      if (!dbExists[i]) {
        await connection.query(
          `CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
        );
      }
      try {
        await connection.query(
          `CREATE USER '${user}'@'%' IDENTIFIED BY ${connection.escape(password)}`,
        );
      } catch (error) {
        throw new Error(`Could not create an isolated database user (${error.code || "database error"}); SQL details were suppressed.`);
      }
      await connection.query(
        `GRANT ALL PRIVILEGES ON \`${database}\`.* TO '${user}'@'%'`,
      );
    }
    await connection.end();
    connection = undefined;
    for (const [environment, credentials] of scoped) {
      await verifyScopedConnection(environment, credentials.url, credentials.user);
    }
    console.log("Created empty, separate development and staging databases with restricted users; identity and privilege checks passed. No production rows were read or changed.");
  }
} catch (error) {
  console.error(`Isolated database provisioning stopped safely (${error.code || error.message || "unknown error"}). No production rows were read or changed.`);
  process.exitCode = 1;
} finally {
  if (connection) await connection.end();
}
