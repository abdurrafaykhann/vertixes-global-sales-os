import { getAppBaseUrl } from "@/lib/app-url";
import { normalizeEmail } from "@/lib/normalize";
import { MissingSecretError, hmacHex, safeEqual } from "@/server/security/secrets";

/**
 * Compliance primitives for commercial email (audit F-05): sender identity + postal
 * address footer, a signed per-recipient unsubscribe link, and RFC 8058 one-click
 * headers. Pure functions here; persistence lives in suppression.ts and enforcement
 * in send-gate.ts.
 *
 * Nothing is invented: the sender identity and postal address come from configuration
 * (COMPLIANCE_SENDER_NAME, COMPLIANCE_POSTAL_ADDRESS). If either is missing, SendGate
 * refuses to send rather than emitting a footer with placeholder text.
 */

export interface ComplianceConfig {
  senderName: string | null;
  postalAddress: string | null;
}

export function getComplianceConfig(env: Record<string, string | undefined> = process.env): ComplianceConfig {
  const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
  return {
    senderName: clean(env.COMPLIANCE_SENDER_NAME),
    postalAddress: clean(env.COMPLIANCE_POSTAL_ADDRESS),
  };
}

export function isComplianceConfigured(config: ComplianceConfig): boolean {
  return Boolean(config.senderName && config.postalAddress);
}

/** Plain-text footer appended to every commercial email. Requires a configured identity. */
export function buildFooter(config: ComplianceConfig, unsubscribeUrl: string): string {
  if (!isComplianceConfigured(config)) {
    throw new Error("Compliance footer requires COMPLIANCE_SENDER_NAME and COMPLIANCE_POSTAL_ADDRESS.");
  }
  return [
    "",
    "--",
    config.senderName,
    // Postal address may be multi-line in the env var, written with literal "\n".
    ...String(config.postalAddress).split(/\\n|\n/).map((l) => l.trim()).filter(Boolean),
    "",
    `Don't want to hear from us? Unsubscribe: ${unsubscribeUrl}`,
  ].join("\n");
}

/** Appends the footer once. Idempotent: an already-footered body is returned unchanged. */
export function appendFooter(body: string, footer: string): string {
  const marker = footer.split("\n").find((l) => l.startsWith("Don't want to hear from us?"));
  if (marker && body.includes(marker)) return body;
  return `${body.replace(/\s+$/, "")}\n${footer}`;
}

// ───────────────────────── unsubscribe tokens ─────────────────────────

const TOKEN_PREFIX = "unsub:";

/** `<base64url(email)>.<hmac>` — self-contained, tamper-evident, no DB row needed. */
export function createUnsubscribeToken(email: string): string {
  const normalized = normalizeEmail(email);
  if (!normalized) throw new Error("Cannot create an unsubscribe token without an email.");
  return `${Buffer.from(normalized, "utf8").toString("base64url")}.${hmacHex(TOKEN_PREFIX + normalized)}`;
}

/** Returns the email a valid token was issued for, or null for anything forged/garbled/unsigned. */
export function parseUnsubscribeToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  let email: string;
  try {
    email = Buffer.from(token.slice(0, dot), "base64url").toString("utf8");
  } catch {
    return null;
  }
  const normalized = normalizeEmail(email);
  if (!normalized || !normalized.includes("@")) return null;
  try {
    return safeEqual(token.slice(dot + 1), hmacHex(TOKEN_PREFIX + normalized)) ? normalized : null;
  } catch (err) {
    if (err instanceof MissingSecretError) return null; // fail closed
    throw err;
  }
}

export function buildUnsubscribeUrl(email: string, baseUrl: string = getAppBaseUrl()): string {
  return `${baseUrl}/api/unsubscribe?t=${encodeURIComponent(createUnsubscribeToken(email))}`;
}

/** RFC 2369 + RFC 8058 one-click headers. */
export function buildListUnsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}
