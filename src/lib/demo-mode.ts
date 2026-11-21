/**
 * True on the public sample-data demo site (a separate deployment with its own database, filled by
 * prisma/seed-showcase.ts). In demo mode the app never sends email, whatever else is configured.
 */
export const isDemoSite = (env: NodeJS.ProcessEnv = process.env) => env.DEMO_MODE === "true";
