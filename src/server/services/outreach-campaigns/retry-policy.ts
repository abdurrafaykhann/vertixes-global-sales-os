/**
 * What to do when sending a follow-up fails. Pure, so every case is a table row in a test.
 *
 *   permanent     the receiving server refused it for good (SMTP 5xx, bad envelope): fail now, don't retry
 *   unavailable   nothing is wrong with THIS message (no mailbox configured, every inbox at its daily limit,
 *                 bad credentials): leave it scheduled and wait, without using up an attempt
 *   transient     anything else (network, timeout, SMTP 4xx): retry later with backoff, up to MAX_ATTEMPTS
 */
export type SendErrorKind = "permanent" | "transient" | "unavailable";

export const MAX_ATTEMPTS = 3;
/** Delay before attempt 2, 3, … (index = attempts already made - 1). */
export const BACKOFF_MS = [15 * 60 * 1000, 60 * 60 * 1000, 4 * 60 * 60 * 1000];

const UNAVAILABLE_NAMES = new Set(["EmailProviderNotConfiguredError", "EmailAccountsExhaustedError"]);
const PERMANENT_CODES = new Set(["EENVELOPE", "EMESSAGE"]);

export function classifySendError(err: unknown): SendErrorKind {
  if (!err || typeof err !== "object") return "transient";
  const e = err as { name?: string; code?: string; responseCode?: number };
  if (e.name && UNAVAILABLE_NAMES.has(e.name)) return "unavailable";
  // Bad credentials are a configuration problem to fix, not a property of this message.
  if (e.code === "EAUTH") return "unavailable";
  if (typeof e.responseCode === "number" && e.responseCode >= 500) return "permanent";
  if (e.code && PERMANENT_CODES.has(e.code)) return "permanent";
  return "transient";
}

export type RetryDecision = { action: "fail" } | { action: "retry"; scheduledFor: Date };

/** `attemptsMade` counts this failed attempt. */
export function decideRetry(attemptsMade: number, now: Date): RetryDecision {
  if (attemptsMade >= MAX_ATTEMPTS) return { action: "fail" };
  const delay = BACKOFF_MS[Math.min(attemptsMade - 1, BACKOFF_MS.length - 1)];
  return { action: "retry", scheduledFor: new Date(now.getTime() + delay) };
}
