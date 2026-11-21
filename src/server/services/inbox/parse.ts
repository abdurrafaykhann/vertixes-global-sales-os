import { simpleParser } from "mailparser";
import { classifyMail, type Classification } from "./classify";
import { normalizeMessageId, parseReferences } from "./threading";

/** Stored bodies are capped so one huge message can't bloat the database. */
export const MAX_BODY_CHARS = 20_000;

export interface ParsedMail {
  /** Normalised Message-ID, or null when the mail had none. */
  messageId: string | null;
  /** Exactly as received, brackets included. */
  rawMessageId: string | null;
  inReplyTo: string | null;
  references: string[];
  fromEmail: string | null;
  fromName: string | null;
  toEmails: string[];
  subject: string | null;
  bodyText: string;
  date: Date | null;
  /** The few headers the classifier used, lower-cased names. */
  headers: Record<string, string>;
  classification: Classification;
}

/** Headers worth keeping: they explain why a message was classified the way it was. */
const KEPT_HEADERS = ["auto-submitted", "precedence", "x-autoreply", "x-autorespond", "x-auto-response-suppress", "x-failed-recipients", "return-path", "list-id", "content-type", "reply-to"];

/** Top-level header block of a raw message, unfolded, with lower-cased names (first occurrence wins). */
export function rawHeaders(source: string): Record<string, string> {
  const end = source.search(/\r?\n\r?\n/);
  const block = (end === -1 ? source : source.slice(0, end)).replace(/\r?\n[ \t]+/g, " ");
  const out: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const name = line.slice(0, i).trim().toLowerCase();
    if (!(name in out)) out[name] = line.slice(i + 1).trim();
  }
  return out;
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*/g, "\n\n")
    .trim();
}

function textOfAttachment(a: { content?: unknown }): string {
  const c = a.content;
  return Buffer.isBuffer(c) ? c.toString("utf8", 0, 16_000) : typeof c === "string" ? c.slice(0, 16_000) : "";
}

export async function parseInbound(source: Buffer | string): Promise<ParsedMail> {
  const raw = typeof source === "string" ? source : source.toString("utf8");
  const parsed = await simpleParser(source);
  const allHeaders = rawHeaders(raw);
  const headers: Record<string, string> = {};
  for (const k of KEPT_HEADERS) if (allHeaders[k] !== undefined) headers[k] = allHeaders[k];

  const from = parsed.from?.value?.[0];
  const toList = Array.isArray(parsed.to) ? parsed.to : parsed.to ? [parsed.to] : [];
  const toEmails = toList.flatMap((t) => t.value.map((v) => v.address?.toLowerCase()).filter((a): a is string => Boolean(a)));

  const text = parsed.text?.trim() || (typeof parsed.html === "string" ? htmlToText(parsed.html) : "");
  const attachments = parsed.attachments ?? [];
  const deliveryStatus = attachments.find((a) => /delivery-status/i.test(a.contentType));
  const original = attachments.find((a) => /rfc822/i.test(a.contentType));

  const rawMessageId = parsed.messageId ?? null;
  const fromEmail = from?.address?.toLowerCase() ?? null;
  const classification = classifyMail({
    fromEmail,
    subject: parsed.subject ?? null,
    headers,
    contentType: allHeaders["content-type"] ?? null,
    deliveryStatus: deliveryStatus ? textOfAttachment(deliveryStatus) : null,
    originalMessage: original ? textOfAttachment(original) : null,
    bodyText: text,
  });

  return {
    messageId: normalizeMessageId(rawMessageId),
    rawMessageId,
    inReplyTo: normalizeMessageId(typeof parsed.inReplyTo === "string" ? parsed.inReplyTo : null),
    references: parseReferences(parsed.references ?? null),
    fromEmail,
    fromName: from?.name?.trim() || null,
    toEmails,
    subject: parsed.subject ?? null,
    bodyText: text.slice(0, MAX_BODY_CHARS),
    date: parsed.date ?? null,
    headers,
    classification,
  };
}
