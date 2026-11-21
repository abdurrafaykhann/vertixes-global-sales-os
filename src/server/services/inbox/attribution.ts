import { db } from "@/server/db";
import { normalizeEmail } from "@/lib/normalize";
import type { ParsedMail } from "./parse";
import { ancestorIds } from "./threading";

export type MatchedBy = "in-reply-to" | "references" | "bounced-message" | "thread" | "sender" | "manual";

export interface Attribution {
  outreachId: string | null;
  matchedBy: MatchedBy | null;
}

/**
 * Works out which outreach an inbound message belongs to.
 *
 * Strongest evidence first: the message names, in In-Reply-To / References (or, for a bounce, in the
 * returned original), the Message-ID of something WE sent. That identifies the exact email regardless of
 * who replied, so a colleague or an alias writing back lands on the right thread. Only when headers give
 * nothing do we fall back to the sender's address, and that is labelled "sender" so a person can see it
 * is the less certain kind of match. Otherwise the message stays unmatched: it is never forced onto a lead.
 */
export async function attribute(mail: ParsedMail): Promise<Attribution> {
  const bounce = mail.classification.kind === "BOUNCE" ? mail.classification.bounce : null;
  const ids = [...ancestorIds(mail), ...(bounce?.originalMessageId ? [bounce.originalMessageId] : [])].filter((v, i, a) => a.indexOf(v) === i);

  if (ids.length > 0) {
    const brackets = ids.flatMap((i) => [i, `<${i}>`]);
    const [sentFirst, sentFollowUp, ourReply, knownThread] = await Promise.all([
      db.outreach.findMany({ where: { sentMessageId: { in: ids } }, select: { id: true, sentMessageId: true } }),
      db.followUp.findMany({ where: { sentMessageId: { in: ids } }, select: { outreachId: true, sentMessageId: true } }),
      db.message.findMany({ where: { direction: "OUTBOUND", externalMessageId: { in: brackets } }, select: { externalMessageId: true, conversation: { select: { outreachId: true } } } }),
      db.mailMessage.findMany({ where: { messageId: { in: ids }, outreachId: { not: null } }, select: { messageId: true, outreachId: true } }),
    ]);

    const found: { id: string; outreachId: string; thread: boolean }[] = [
      ...sentFirst.map((o) => ({ id: o.sentMessageId!, outreachId: o.id, thread: false })),
      ...sentFollowUp.map((f) => ({ id: f.sentMessageId!, outreachId: f.outreachId, thread: false })),
      ...ourReply.map((m) => ({ id: m.externalMessageId!.replace(/^<|>$/g, "").toLowerCase(), outreachId: m.conversation.outreachId, thread: false })),
      ...knownThread.map((m) => ({ id: m.messageId, outreachId: m.outreachId!, thread: true })),
    ];
    // Nearest ancestor wins; among equals, something we sent beats a thread we merely saw.
    found.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id) || Number(a.thread) - Number(b.thread));
    const best = found[0];
    if (best) {
      const matchedBy: MatchedBy = best.thread
        ? "thread"
        : bounce && best.id === bounce.originalMessageId
          ? "bounced-message"
          : best.id === mail.inReplyTo
            ? "in-reply-to"
            : "references";
      return { outreachId: best.outreachId, matchedBy };
    }
  }

  // Fallback: the address that wrote (or, for a bounce, the address that bounced) belongs to a contact we emailed.
  const email = normalizeEmail(bounce ? bounce.recipient : mail.fromEmail);
  if (email) {
    const contact = await db.contact.findFirst({ where: { email }, select: { companyId: true } });
    if (contact) {
      const outreach = await db.outreach.findFirst({ where: { companyId: contact.companyId, status: "SENT" }, orderBy: { sentAt: "desc" }, select: { id: true } });
      if (outreach) return { outreachId: outreach.id, matchedBy: "sender" };
    }
  }
  return { outreachId: null, matchedBy: null };
}
