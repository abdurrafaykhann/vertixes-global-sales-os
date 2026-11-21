import { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import type { InboxSource, RawInboundMail } from "@/server/providers/email-inbox-provider";
import { getAllInboxSources } from "@/server/providers/get-email-inbox-provider";
import { defaultReplyDeps, processHumanReply, type ReplyDeps } from "../conversations";
import { attribute } from "./attribution";
import { applyBounce } from "./bounce";
import { parseInbound, type ParsedMail } from "./parse";
import { synthesizeMessageId, threadRoot } from "./threading";

/**
 * Inbox sync: bring every new message in a mailbox into the database, then act on it.
 *
 * Two phases, deliberately separate:
 *  1. INGEST: read by UID past a stored cursor, parse, attribute, and store EVERY message (human replies,
 *     bounces, auto-replies, and mail we can't place), before anything else happens. The cursor only
 *     advances once the whole batch is stored, so a crash mid-batch re-reads it (storing is idempotent on
 *     the Message-ID), and nothing is ever lost because later processing failed.
 *  2. PROCESS: for stored, attributed mail not yet acted on, classify human replies (AI) and apply bounces.
 *     A failure here leaves the message stored and un-processed, and the next sync retries it.
 *
 * Nothing about the mailbox is ever modified (see ImapInboxProvider).
 */

export interface SyncDeps {
  sources: () => Promise<InboxSource[]>;
  reply: ReplyDeps;
  now: () => Date;
}

export const defaultSyncDeps: SyncDeps = { sources: getAllInboxSources, reply: defaultReplyDeps, now: () => new Date() };

export interface SyncSummary {
  mailboxes: number;
  fetched: number;
  stored: number;
  duplicates: number;
  matched: number;
  unmatched: number;
  humanReplies: number;
  bounces: number;
  autoReplies: number;
  unreadable: number;
  repliesProcessed: number;
  escalated: number;
  bouncesSuppressed: number;
  processingFailures: number;
  errors: string[];
}

const emptySummary = (): SyncSummary => ({
  mailboxes: 0, fetched: 0, stored: 0, duplicates: 0, matched: 0, unmatched: 0, humanReplies: 0, bounces: 0, autoReplies: 0,
  unreadable: 0, repliesProcessed: 0, escalated: 0, bouncesSuppressed: 0, processingFailures: 0, errors: [],
});

/** Process at most this many stored messages per sync: each human reply is an AI call. */
export const PROCESS_BATCH = 50;

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ───────────────────────────────────────────── phase 1: ingest ─────────────────────────────────────────────

async function ingest(accountKey: string, uidValidity: string, raw: RawInboundMail, deps: SyncDeps, s: SyncSummary): Promise<void> {
  s.fetched++;
  const now = deps.now();
  let parsed: ParsedMail | null = null;
  try {
    parsed = await parseInbound(raw.source);
  } catch (err) {
    console.warn(`Inbox ${accountKey} uid ${raw.uid} could not be parsed:`, errMsg(err));
  }

  const messageId = parsed?.messageId ?? synthesizeMessageId(accountKey, uidValidity, raw.uid);
  const exists = await db.mailMessage.findUnique({ where: { accountKey_messageId: { accountKey, messageId } }, select: { id: true } });
  if (exists) {
    s.duplicates++;
    return;
  }

  // A message we cannot read is still recorded: a person can open the original in their mail client.
  if (!parsed) {
    try {
      await db.mailMessage.create({
        data: { accountKey, uid: raw.uid, messageId, bodyText: "(This message could not be read by the inbox sync.)", receivedAt: now, status: "UNMATCHED", processedAt: now },
      });
      s.stored++;
      s.unmatched++;
      s.unreadable++;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      s.duplicates++;
    }
    return;
  }

  const kind = parsed.classification.kind;
  const bounce = parsed.classification.kind === "BOUNCE" ? parsed.classification.bounce : null;
  // Without a sender we can't reply to or classify a human message; keep it for a person.
  const attribution = kind === "HUMAN" && !parsed.fromEmail ? { outreachId: null, matchedBy: null } : await attribute(parsed);
  const receivedAt = parsed.date ?? now;

  const root = bounce?.originalMessageId ?? threadRoot({ messageId, inReplyTo: parsed.inReplyTo, references: parsed.references });
  const thread = await db.mailThread.upsert({
    where: { rootMessageId: root },
    create: { rootMessageId: root, subject: parsed.subject, outreachId: attribution.outreachId, lastMessageAt: receivedAt },
    update: { lastMessageAt: receivedAt, ...(attribution.outreachId ? { outreachId: attribution.outreachId } : {}) },
  });

  try {
    await db.mailMessage.create({
      data: {
        accountKey,
        uid: raw.uid,
        messageId,
        rawMessageId: parsed.rawMessageId,
        inReplyTo: parsed.inReplyTo,
        references: parsed.references,
        fromEmail: parsed.fromEmail,
        fromName: parsed.fromName,
        toEmails: parsed.toEmails,
        subject: parsed.subject,
        bodyText: parsed.bodyText,
        receivedAt,
        headers: parsed.headers,
        kind,
        bounceRecipient: bounce?.recipient ?? null,
        bounceStatus: bounce?.status ?? null,
        bouncePermanent: bounce?.permanent ?? null,
        status: attribution.outreachId ? "MATCHED" : "UNMATCHED",
        matchedBy: attribution.matchedBy,
        threadId: thread.id,
        outreachId: attribution.outreachId,
        // Auto-replies need no follow-on work. Human replies and bounces are acted on in phase 2.
        processedAt: kind === "AUTO_REPLY" ? now : null,
      },
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err; // another sync stored it first
    s.duplicates++;
    return;
  }

  s.stored++;
  if (attribution.outreachId) s.matched++;
  else s.unmatched++;
  if (kind === "HUMAN") s.humanReplies++;
  else if (kind === "BOUNCE") s.bounces++;
  else s.autoReplies++;
}

async function syncOne(source: InboxSource, deps: SyncDeps, s: SyncSummary): Promise<void> {
  const state = await db.mailAccountSyncState.upsert({
    where: { accountKey_mailbox: { accountKey: source.accountKey, mailbox: "INBOX" } },
    create: { accountKey: source.accountKey },
    update: {},
  });
  try {
    const result = await source.provider.fetchNew({ uidValidity: state.uidValidity, lastUid: state.lastUid });
    for (const raw of result.mails) await ingest(source.accountKey, result.uidValidity, raw, deps, s);
    // Advance only now that the whole batch is stored.
    const highest = result.mails.reduce((m, x) => Math.max(m, x.uid), result.reset ? 0 : state.lastUid);
    await db.mailAccountSyncState.update({
      where: { id: state.id },
      data: { uidValidity: result.uidValidity, lastUid: highest, lastPolledAt: deps.now(), lastError: null },
    });
  } catch (err) {
    await db.mailAccountSyncState.update({ where: { id: state.id }, data: { lastPolledAt: deps.now(), lastError: errMsg(err).slice(0, 500) } });
    s.errors.push(`${source.accountKey}: ${errMsg(err)}`);
  }
}

// ──────────────────────────────────────────── phase 2: process ────────────────────────────────────────────

/** Acts on one stored, attributed message. Throws if it could not be completed, leaving it to retry. */
export async function processMail(mailId: string, deps: Pick<SyncDeps, "reply">, s?: SyncSummary): Promise<void> {
  const m = await db.mailMessage.findUnique({ where: { id: mailId } });
  if (!m || m.processedAt || m.status !== "MATCHED" || !m.outreachId) return;

  if (m.kind === "BOUNCE") {
    const r = await applyBounce({
      outreachId: m.outreachId,
      recipient: m.bounceRecipient,
      status: m.bounceStatus,
      permanent: m.bouncePermanent,
      reason: m.subject ?? "delivery failure report",
    });
    if (r.action === "suppressed" && s) s.bouncesSuppressed++;
  } else if (m.kind === "HUMAN") {
    const outcome = await processHumanReply(
      {
        rawMessageId: m.rawMessageId ?? `<${m.messageId}>`,
        fromEmail: m.fromEmail ?? "",
        subject: m.subject,
        body: m.bodyText,
        receivedAt: m.receivedAt,
        outreachId: m.outreachId,
      },
      deps.reply,
    );
    if (outcome.status === "processed" && s) {
      s.repliesProcessed++;
      if (outcome.escalated) s.escalated++;
    }
  }
  await db.mailMessage.update({ where: { id: m.id }, data: { processedAt: new Date() } });
}

async function processPending(deps: SyncDeps, s: SyncSummary): Promise<void> {
  const pending = await db.mailMessage.findMany({
    where: { processedAt: null, status: "MATCHED", kind: { in: ["HUMAN", "BOUNCE"] } },
    orderBy: { receivedAt: "asc" },
    take: PROCESS_BATCH,
    select: { id: true },
  });
  for (const { id } of pending) {
    try {
      await processMail(id, deps, s);
    } catch (err) {
      s.processingFailures++;
      console.warn(`Inbox message ${id} could not be processed yet (it stays stored and will be retried):`, errMsg(err));
    }
  }
}

export async function syncInboxes(deps: SyncDeps = defaultSyncDeps): Promise<SyncSummary> {
  const s = emptySummary();
  const sources = await deps.sources();
  s.mailboxes = sources.length;
  for (const source of sources) await syncOne(source, deps, s);
  await processPending(deps, s);
  return s;
}

/**
 * Compatibility entry point used by the scheduled maintenance step and the manual "check inbox" route:
 * the same shape as before, now backed by the cursor-based sync.
 */
export async function checkInboxAndClassify(deps: SyncDeps = defaultSyncDeps) {
  const r = await syncInboxes(deps);
  if (r.mailboxes > 0 && r.errors.length === r.mailboxes) throw new Error(r.errors.join("; "));
  return { processed: r.repliesProcessed, escalated: r.escalated, unmatched: r.unmatched, total: r.fetched };
}
