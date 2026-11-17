import { describe } from "vitest";

/** True when a scratch Postgres is configured (see scripts/test-integration.mjs). */
export const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);

/** `describe` that is skipped (not failed) when no scratch database is available. */
export const describeDb = describe.skipIf(!hasTestDb);

/** Empties every table (not the migrations table) so each test starts clean. Scratch DB only. */
export async function resetDb(): Promise<void> {
  const { db } = await import("@/server/db");
  const dbName = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname.replace(/^\//, "");
  if (!/_test$/.test(dbName)) throw new Error(`resetDb refused: "${dbName}" is not a *_test database.`);

  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"${t.tablename}"`).join(", ");
  await db.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}
