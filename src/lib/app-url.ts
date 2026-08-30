/**
 * Absolute base URL for this deployment — used to build links (e.g. a
 * website concept preview URL) that need to be valid outside the
 * dashboard itself, such as inside a sent outreach email. APP_URL is
 * the explicit override; VERCEL_URL is set automatically by Vercel on
 * every deployment; localhost is the dev fallback.
 */
export function getAppBaseUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}
