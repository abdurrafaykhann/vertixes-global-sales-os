import { safeEqual } from "@/server/security/secrets";

/**
 * Auth for endpoints n8n calls into (not a logged-in dashboard user, so
 * the normal NextAuth session check doesn't apply). Checked against
 * N8N_WEBHOOK_SECRET — see docs/workflows.md §n8n integration boundary.
 */
export function verifyN8nWebhookSecret(req: Request): boolean {
  const expected = process.env.N8N_WEBHOOK_SECRET;
  if (!expected) return false; // never treat "unconfigured" as "open"

  const provided =
    req.headers.get("x-vertixes-webhook-secret") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

  if (!provided) return false;
  return safeEqual(provided, expected); // constant-time (audit F-13)
}
