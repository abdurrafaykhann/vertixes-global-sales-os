// Runs the test suite INCLUDING the real-Postgres integration tests.
//
//   npm run test:int
//
// Creates (if needed) and migrates a scratch database next to your dev one, then runs
// vitest against it. Safety: it only ever touches a database whose name ends in "_test",
// and refuses to run otherwise, so dev/production data can never be reset by a test.
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

function deriveTestUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  if (!process.env.DATABASE_URL) {
    console.error("Set TEST_DATABASE_URL (or DATABASE_URL, from which a *_test database is derived).");
    process.exit(1);
  }
  const url = new URL(process.env.DATABASE_URL);
  const name = url.pathname.replace(/^\//, "");
  url.pathname = `/${name.endsWith("_test") ? name : `${name}_test`}`;
  return url.toString();
}

const testUrl = deriveTestUrl();
const dbName = new URL(testUrl).pathname.replace(/^\//, "");
if (!/_test$/.test(dbName)) {
  console.error(`Refusing to run: database "${dbName}" does not end in "_test".`);
  process.exit(1);
}

// Connect to the maintenance database to create the scratch database if it is missing.
const adminUrl = new URL(testUrl);
adminUrl.pathname = "/postgres";
const admin = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
try {
  const exists = await admin.$queryRawUnsafe(`SELECT 1 FROM pg_database WHERE datname = '${dbName.replace(/'/g, "''")}'`);
  if (exists.length === 0) {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
    console.log(`Created scratch database ${dbName}`);
  }
} finally {
  await admin.$disconnect();
}

const env = { ...process.env, TEST_DATABASE_URL: testUrl, DATABASE_URL: testUrl };
const run = (cmd, args) => spawnSync(cmd, args, { stdio: "inherit", shell: true, env }).status ?? 1;

if (run("npx", ["prisma", "migrate", "deploy"]) !== 0) process.exit(1);
process.exit(run("npx", ["vitest", "run", ...process.argv.slice(2)]));
