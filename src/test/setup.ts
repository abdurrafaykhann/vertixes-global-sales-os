/**
 * Vitest setup. When integration tests are enabled (TEST_DATABASE_URL set) every module that
 * imports the Prisma client must talk to the scratch database — never the dev database.
 */
const testUrl = process.env.TEST_DATABASE_URL;
if (testUrl) {
  const dbName = new URL(testUrl).pathname.replace(/^\//, "");
  if (!/_test$/.test(dbName)) {
    throw new Error(`TEST_DATABASE_URL must point at a database ending in "_test" (got "${dbName}").`);
  }
  process.env.DATABASE_URL = testUrl;
}
