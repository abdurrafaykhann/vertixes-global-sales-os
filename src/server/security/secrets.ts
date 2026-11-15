import crypto from "node:crypto";

/**
 * Shared secret helpers (audit F-13).
 *
 * Signing tokens must never fall back to a literal, publicly known secret: if
 * AUTH_SECRET is unset the app is misconfigured and must fail closed, not
 * silently sign with "dev-fallback-secret".
 */
export class MissingSecretError extends Error {
  constructor(name: string) {
    super(`${name} is not set. Refusing to sign or verify without it.`);
    this.name = "MissingSecretError";
  }
}

/** Returns AUTH_SECRET or throws. Use for SIGNING. */
export function requireAuthSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new MissingSecretError("AUTH_SECRET");
  return secret;
}

/** HMAC-SHA256 hex of `payload` with AUTH_SECRET. Throws if AUTH_SECRET is unset. */
export function hmacHex(payload: string): string {
  return crypto.createHmac("sha256", requireAuthSecret()).update(payload).digest("hex");
}

/** Constant-time string comparison that is also safe for unequal lengths. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/**
 * Verify an HMAC token. Returns false (never throws) when the token is missing,
 * wrong, or AUTH_SECRET is unset, so callers can respond 401 uniformly.
 */
export function verifyHmacToken(payload: string, token: string | null | undefined): boolean {
  if (!token) return false;
  try {
    return safeEqual(token, hmacHex(payload));
  } catch (err) {
    if (err instanceof MissingSecretError) return false;
    throw err;
  }
}
