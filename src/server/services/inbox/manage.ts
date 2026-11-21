import type { MailKind, MailStatus, Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { audit } from "../audit";
import { defaultSyncDeps, processMail, type SyncDeps } from "./sync";

/** What a person can do with stored mail: browse it, attach an unmatched message to a lead, or dismiss it. */

export class InboxActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InboxActionError";
  }
}

export type InboxView = "all" | "unmatched" | "bounces" | "auto";

const VIEW_WHERE: Record<InboxView, Prisma.MailMessageWhereInput> = {
  all: { status: { not: "IGNORED" } },
  unmatched: { status: "UNMATCHED" },
  bounces: { kind: "BOUNCE", status: { not: "IGNORED" } },
  auto: { kind: "AUTO_REPLY", status: { not: "IGNORED" } },
};

export async function listInbox(view: InboxView = "all", take = 100) {
  const [messages, counts] = await Promise.all([
    db.mailMessage.findMany({ where: VIEW_WHERE[view], orderBy: { receivedAt: "desc" }, take }),
    Promise.all((Object.keys(VIEW_WHERE) as InboxView[]).map(async (v) => [v, await db.mailMessage.count({ where: VIEW_WHERE[v] })] as const)),
  ]);

  // Show which company each matched message belongs to.
  const outreachIds = [...new Set(messages.map((m) => m.outreachId).filter((id): id is string => Boolean(id)))];
  const outreaches = await db.outreach.findMany({ where: { id: { in: outreachIds } }, select: { id: true, leadId: true, company: { select: { name: true } } } });
  const byId = new Map(outreaches.map((o) => [o.id, o]));

  return {
    counts: Object.fromEntries(counts) as Record<InboxView, number>,
    messages: messages.map((m) => ({
      id: m.id,
      fromEmail: m.fromEmail,
      fromName: m.fromName,
      subject: m.subject,
      snippet: m.bodyText.replace(/\s+/g, " ").trim().slice(0, 200),
      receivedAt: m.receivedAt,
      kind: m.kind as MailKind,
      status: m.status as MailStatus,
      matchedBy: m.matchedBy,
      bounceRecipient: m.bounceRecipient,
      bounceStatus: m.bounceStatus,
      bouncePermanent: m.bouncePermanent,
      companyName: m.outreachId ? (byId.get(m.outreachId)?.company.name ?? null) : null,
      leadId: m.outreachId ? (byId.get(m.outreachId)?.leadId ?? null) : null,
      processed: m.processedAt !== null,
    })),
  };
}

/** Leads that have a sent email, as targets for attributing unmatched mail. */
export function listAttributionTargets() {
  return db.outreach.findMany({
    where: { status: "SENT" },
    orderBy: { sentAt: "desc" },
    take: 200,
    select: { id: true, sentAt: true, subject: true, company: { select: { name: true } } },
  });
}

/** A person says "this message belongs to that outreach". It then goes through the normal handling. */
export async function attributeMail(mailId: string, outreachId: string, userId: string, deps: Pick<SyncDeps, "reply"> = defaultSyncDeps): Promise<void> {
  const mail = await db.mailMessage.findUnique({ where: { id: mailId } });
  if (!mail) throw new InboxActionError("Message not found.");
  if (mail.status === "MATCHED") throw new InboxActionError("This message is already attached to a lead.");
  const outreach = await db.outreach.findUnique({ where: { id: outreachId }, select: { id: true, status: true } });
  if (!outreach) throw new InboxActionError("That email wasn't found.");
  if (outreach.status !== "SENT") throw new InboxActionError("Only a reply to an email that was actually sent can be attached.");
  if (mail.kind === "HUMAN" && !mail.fromEmail) throw new InboxActionError("This message has no sender address, so it can't be handled as a reply.");

  await db.mailMessage.update({ where: { id: mailId }, data: { status: "MATCHED", matchedBy: "manual", outreachId, attributedById: userId, processedAt: null } });
  if (mail.threadId) await db.mailThread.update({ where: { id: mail.threadId }, data: { outreachId } });
  await audit({ actor: "USER", userId, action: "inbox.attribute", entityType: "MailMessage", entityId: mailId, detail: { outreachId, kind: mail.kind } });
  await processMail(mailId, deps);
}

/** Dismiss a message. Its body is wiped: an unrelated personal email shouldn't linger in the database. */
export async function ignoreMail(mailId: string, userId: string): Promise<void> {
  const mail = await db.mailMessage.findUnique({ where: { id: mailId }, select: { id: true, status: true } });
  if (!mail) throw new InboxActionError("Message not found.");
  if (mail.status === "MATCHED") throw new InboxActionError("This message is attached to a lead; it can't be ignored.");
  await db.mailMessage.update({ where: { id: mailId }, data: { status: "IGNORED", bodyText: "", processedAt: new Date() } });
  await audit({ actor: "USER", userId, action: "inbox.ignore", entityType: "MailMessage", entityId: mailId });
}
