import { normalizeMessageId } from "./threading";

/**
 * Pure classification of an inbound message as a person's reply, an automatic reply (out of office), or a
 * delivery-failure report (bounce). Decided from headers and structure first (RFC 3464 delivery status
 * notifications, RFC 3834 Auto-Submitted), with conservative text fallbacks for servers that don't follow
 * the standards. When the evidence is ambiguous it says so (permanent: null) instead of guessing, because
 * a wrong "hard bounce" would permanently suppress a good address.
 */

export interface BounceInfo {
  recipient: string | null;
  /** Enhanced status code like "5.1.1", when the server gave one. */
  status: string | null;
  /** true = permanent failure; false = temporary; null = the report doesn't say. */
  permanent: boolean | null;
  diagnostic: string | null;
  /** The Message-ID of OUR email that bounced, read from the returned original. */
  originalMessageId: string | null;
  reason: string;
}

export type Classification =
  | { kind: "HUMAN" }
  | { kind: "AUTO_REPLY"; reason: string }
  | { kind: "BOUNCE"; bounce: BounceInfo };

export interface ClassifyInput {
  fromEmail: string | null;
  subject: string | null;
  /** Lower-cased header names. */
  headers: Record<string, string>;
  contentType: string | null;
  /** Text of a message/delivery-status part, when present. */
  deliveryStatus: string | null;
  /** Headers (or full text) of the original message returned inside a bounce, when present. */
  originalMessage: string | null;
  bodyText: string;
}

// ───────────────────────────────── bounces ─────────────────────────────────

interface DsnFields {
  recipient: string | null;
  action: string | null;
  status: string | null;
  diagnostic: string | null;
}

/** Parses the per-recipient fields of a message/delivery-status part (RFC 3464). */
export function parseDeliveryStatus(text: string): DsnFields {
  // The part is groups of "Field: value" lines separated by blank lines: one per-message group, then
  // one group per recipient. The recipient group is the one with Final-Recipient / Action.
  const groups = text.replace(/\r\n/g, "\n").split(/\n\s*\n/);
  const unfold = (g: string) => g.replace(/\n[ \t]+/g, " ");
  const field = (g: string, name: string) => unfold(g).match(new RegExp(`^${name}:\\s*(.+)$`, "im"))?.[1]?.trim() ?? null;
  const group = groups.find((g) => /^(final-recipient|action):/im.test(g)) ?? "";
  const rawRecipient = field(group, "Final-Recipient") ?? field(group, "Original-Recipient");
  const recipient = rawRecipient?.replace(/^[a-z0-9-]+;\s*/i, "").replace(/^<|>$/g, "").trim().toLowerCase() || null;
  return {
    recipient,
    action: field(group, "Action")?.toLowerCase() ?? null,
    status: field(group, "Status")?.match(/\b[245]\.\d{1,3}\.\d{1,3}\b/)?.[0] ?? null,
    diagnostic: field(group, "Diagnostic-Code")?.replace(/^[a-z0-9-]+;\s*/i, "") ?? null,
  };
}

const BOUNCE_SENDER = /^(mailer-daemon|postmaster|mail-daemon|mailerdaemon|bounce[s]?|noreply-dsn)$/i;
const BOUNCE_SUBJECT = /(undeliver|delivery (status|failure|has failed)|returned mail|failure notice|could not be delivered|couldn'?t be delivered|mail delivery (failed|system)|message not delivered|delivery problem|not delivered)/i;
const PERMANENT_TEXT = /(user unknown|unknown user|no such user|does not exist|doesn'?t exist|mailbox (unavailable|not found)|invalid (recipient|address)|address rejected|recipient (address )?rejected|account (has been )?(disabled|closed)|no mailbox here|domain not found|unrouteable address)/i;
const TEMPORARY_TEXT = /(mailbox (is )?full|over quota|quota exceeded|try again later|temporar(y|ily)|deferred|greylist)/i;

function emailsIn(text: string): string[] {
  return [...text.matchAll(/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi)].map((m) => m[0].toLowerCase());
}

function originalIdFrom(original: string | null): string | null {
  if (!original) return null;
  const m = original.match(/^message-id:\s*(<[^>\s]+>)/im);
  return normalizeMessageId(m?.[1] ?? null);
}

function classifyBounce(input: ClassifyInput): BounceInfo | null {
  const isReport = /multipart\/report/i.test(input.contentType ?? "") && /delivery-status/i.test(input.contentType ?? "");
  const local = (input.fromEmail ?? "").split("@")[0] ?? "";
  const looksLikeBounce = isReport || Boolean(input.deliveryStatus) || (BOUNCE_SENDER.test(local) && BOUNCE_SUBJECT.test(input.subject ?? ""));
  if (!looksLikeBounce) return null;

  const originalMessageId = originalIdFrom(input.originalMessage);

  // 1. A proper delivery status notification: trust its fields.
  if (input.deliveryStatus) {
    const d = parseDeliveryStatus(input.deliveryStatus);
    if (d.action === "delivered" || d.action === "relayed" || d.action === "expanded") {
      return { recipient: d.recipient, status: d.status, permanent: false, diagnostic: d.diagnostic, originalMessageId, reason: `delivery notification (${d.action}), not a failure` };
    }
    const cls = d.status?.[0];
    const permanent = d.action === "failed" ? (cls === "5" ? true : cls === "4" ? false : null) : d.action === "delayed" ? false : null;
    return { recipient: d.recipient, status: d.status, permanent, diagnostic: d.diagnostic, originalMessageId, reason: `delivery status notification: ${d.action ?? "unknown action"}${d.status ? ` ${d.status}` : ""}` };
  }

  // 2. A bounce without a machine-readable part: read what the text and headers say, and say "unknown" otherwise.
  const text = `${input.subject ?? ""}\n${input.bodyText}`;
  const failedHeader = input.headers["x-failed-recipients"];
  const candidates = [...(failedHeader ? emailsIn(failedHeader) : []), ...emailsIn(input.bodyText).filter((e) => e !== (input.fromEmail ?? "").toLowerCase())];
  const recipient = candidates[0] ?? null;
  const status = text.match(/\b[245]\.\d{1,3}\.\d{1,3}\b/)?.[0] ?? null;
  let permanent: boolean | null = null;
  if (TEMPORARY_TEXT.test(text) || status?.startsWith("4")) permanent = false;
  else if (status?.startsWith("5") || PERMANENT_TEXT.test(text)) permanent = true;
  return { recipient, status, permanent, diagnostic: null, originalMessageId, reason: "delivery failure message without a delivery status part" };
}

// ──────────────────────────────── auto-replies ────────────────────────────────

const AUTO_SUBJECT = /^\s*(re:\s*)?(auto(matic)?[\s-]*(reply|response|responder)|autoreply|out of (the )?office|ooo\b|away from (my )?(desk|office)|vacation (auto[\s-]?)?reply|i('| a)m (currently )?(out|away))/i;

function classifyAutoReply(input: ClassifyInput): string | null {
  const h = input.headers;
  const autoSubmitted = h["auto-submitted"]?.trim().toLowerCase();
  if (autoSubmitted && autoSubmitted !== "no") return `Auto-Submitted: ${autoSubmitted}`;
  if (h["x-autoreply"] !== undefined || h["x-autorespond"] !== undefined) return "X-Autoreply header";
  if (/^(auto[_-]?reply|auto_reply|junk|bulk)$/i.test(h["precedence"]?.trim() ?? "")) return `Precedence: ${h["precedence"].trim().toLowerCase()}`;
  if (h["x-auto-response-suppress"] !== undefined) return "X-Auto-Response-Suppress header (automatic message)";
  if (AUTO_SUBJECT.test(input.subject ?? "")) return "automatic-reply subject line";
  return null;
}

export function classifyMail(input: ClassifyInput): Classification {
  const bounce = classifyBounce(input);
  if (bounce) return { kind: "BOUNCE", bounce };
  const auto = classifyAutoReply(input);
  if (auto) return { kind: "AUTO_REPLY", reason: auto };
  return { kind: "HUMAN" };
}
