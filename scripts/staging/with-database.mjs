import { spawn } from "node:child_process";
import { scopedCredentials, verifyScopedConnection } from "./env.mjs";

const [environment, separator, command, ...args] = process.argv.slice(2);
if (!separator || separator !== "--" || !command) {
  console.error("Usage: node scripts/staging/with-database.mjs <development|staging> -- <command> [args...]");
  process.exit(2);
}

let scoped;
try {
  scoped = await scopedCredentials(environment);
  const identity = await verifyScopedConnection(environment, scoped.url, scoped.user);
  if (identity.database === scoped.productionDatabase) {
    throw new Error("Production database identity matched the selected environment.");
  }
} catch (error) {
  console.error(`Refusing to start isolated ${environment} process: ${error.code || error.message}`);
  process.exit(1);
}

const childEnv = {
  ...process.env,
  DATABASE_URL: scoped.url,
  DRIZZLE_DATABASE_URL: scoped.url,
  DUODEAL_DATABASE_ENV: environment,
};
delete childEnv.DUODEAL_DEV_DB_PASSWORD;
delete childEnv.DUODEAL_STAGING_DB_PASSWORD;

console.log(`Verified isolated DUODEAL ${environment} database identity; launching child process.`);
const child = spawn(command, args, { stdio: "inherit", env: childEnv, shell: process.platform === "win32" });
child.on("error", (error) => {
  console.error(`Could not start the requested process: ${error.message}`);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
