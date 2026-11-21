/**
 * Pure helpers for threading email by its headers (RFC 5322: Message-ID, In-Reply-To, References).
 * A reply is attributed by the Message-ID of something we sent, never by guessing from who wrote it, so
 * a reply from a colleague or an alias still lands on the right thread.
 *
 * Message-IDs are compared normalised: angle brackets stripped, lower-cased. (RFC 5322 treats the local
 * part as case-sensitive, but real systems compare case-insensitively and mixed-case ids are rare.)
 */

export function normalizeMessageId(id: string | null | undefined): string | null {
  if (!id) return null;
  const bracketed = id.match(/<([^<>\s]+)>/);
  const v = (bracketed ? bracketed[1] : id).trim().replace(/^<|>$/g, "");
  return v ? v.toLowerCase() : null;
}

/** All ids in a References / In-Reply-To header, oldest first, de-duplicated. */
export function parseReferences(value: string | string[] | null | undefined): string[] {
  if (!value) return [];
  const text = Array.isArray(value) ? value.join(" ") : value;
  const bracketed = [...text.matchAll(/<([^<>\s]+)>/g)].map((m) => m[1].toLowerCase());
  const ids = bracketed.length ? bracketed : text.split(/\s+/).map((t) => normalizeMessageId(t)).filter((t): t is string => Boolean(t));
  return [...new Set(ids)];
}

/** Ids this message is a reply to, nearest ancestor first: In-Reply-To, then References from newest to oldest. */
export function ancestorIds(mail: { inReplyTo?: string | null; references: string[] }): string[] {
  const out: string[] = [];
  const reply = normalizeMessageId(mail.inReplyTo);
  if (reply) out.push(reply);
  for (const r of [...mail.references].reverse()) if (!out.includes(r)) out.push(r);
  return out;
}

/** The id that identifies the whole conversation: its first message. */
export function threadRoot(mail: { messageId: string; inReplyTo?: string | null; references: string[] }): string {
  return mail.references[0] ?? normalizeMessageId(mail.inReplyTo) ?? mail.messageId;
}

/** Mail with no Message-ID still needs a stable identity so a re-read never stores it twice. */
export function synthesizeMessageId(accountKey: string, uidValidity: string | null, uid: number): string {
  return `imap:${accountKey}:${uidValidity ?? "0"}:${uid}`;
}

export function replySubject(subject: string | null | undefined): string {
  const s = (subject ?? "").trim();
  if (!s) return "Re: your message";
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

/** Headers that make our reply thread under the message it answers, in every mail client. */
export function buildReplyHeaders(parent: { messageId: string; rawMessageId?: string | null; references: string[] }): Record<string, string> {
  const wrap = (id: string) => `<${id}>`;
  const parentId = parent.rawMessageId && /^<.+>$/.test(parent.rawMessageId.trim()) ? parent.rawMessageId.trim() : wrap(parent.messageId);
  const chain = [...parent.references.map(wrap), parentId].filter((v, i, a) => a.indexOf(v) === i);
  return { "In-Reply-To": parentId, References: chain.join(" ") };
}
