import { db } from "@/server/db";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { pickEmailProviderForSend } from "@/server/providers/get-email-provider";
import { EmailProviderNotConfiguredError } from "@/server/providers/email-provider";
import { hasAnyEmailAccounts, recordAccountSend } from "./email-accounts";
import { getLatestResearchBundle } from "./research-retrieval";
import { getConversationSettings, getDailySendUsage, recordDailySendUsage } from "./settings";
import { logActivity } from "./activity";
import { audit } from "./audit";
import { sendViaGate } from "./send-gate";
import { addSuppression } from "./suppression";
import { buildReplyHeaders, normalizeMessageId } from "./inbox/threading";
import { decideReply, extractReferrals, withBookingLink } from "./reply-rules";
import { getCalBookingUrl } from "./cal-integration";
import { recordFact } from "./provenance";
import { checkOutreachQuality } from "./outreach-quality";
import {
  replyClassificationResultSchema,
  conversationResponseResultSchema,
} from "@/lib/validation/conversations";

const STOP_LEAD_STATUSES = new Set(["QUALIFIED_CONVERSATION", "MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"]);

/** Checked before every Outreach/FollowUp send — enforced at the send layer, never just advisory. */
export async function hasUnsubscribed(companyId: string): Promise<boolean> {
  const message = await db.message.findFirst({
    where: { conversation: { companyId }, intent: "UNSUBSCRIBE" },
  });
  return Boolean(message);
}

async function stopFollowUpsForOutreach(outreachId: string, reason: string) {
  const followUps = await db.followUp.findMany({ where: { outreachId, status: "SCHEDULED" } });
  for (const fu of followUps) {
    await db.followUp.update({ where: { id: fu.id }, data: { status: "STOPPED", stoppedReason: reason } });
  }
  if (followUps.length > 0) {
    const outreach = await db.outreach.findUnique({ where: { id: outreachId } });
    if (outreach) {
      await logActivity({
        companyId: outreach.companyId,
        leadId: outreach.leadId,
        type: "FOLLOWUP_STOPPED",
        message: `${followUps.length} scheduled follow-up(s) stopped: ${reason}`,
      });
    }
  }
}

export async function classifyReply(body: string, subject: string | null, companyName: string) {
  const ai = await getAIProvider();
  const systemPrompt = [
    "You classify an inbound email reply from a sales prospect. Choose exactly one intent from the",
    "given enum, a sentiment, and a confidence (0-100, honest — a genuinely ambiguous reply should get",
    "a low confidence, not a padded number). PRICE takes priority over every other intent: if the reply",
    "asks about cost, pricing, quotes, or budget ANYWHERE in the text — even if it also expresses",
    "interest or asks other questions — the intent must be PRICE, never INTERESTED or QUESTION. Only",
    "use INTERESTED when there is no pricing question at all. Use REFERRAL when the reply points to a",
    "different, named person to contact instead. Use OUT_OF_OFFICE for an automated out-of-office/",
    "vacation auto-reply, never a real human response. Base this only on the actual text given,",
    "never guess beyond what's written. Respond with JSON matching the given schema only.",
  ].join(" ");
  const userMessage = [`From: a contact at ${companyName}`, `Subject: ${subject ?? "(none)"}`, "", body].join(
    "\n",
  );

  const res = await ai.complete({
    task: "conversation.classify",
    systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    responseSchema: replyClassificationResultSchema,
  });
  return res.parsed!;
}

async function draftResponse(
  companyId: string,
  companyName: string,
  replyBody: string,
  intent: string,
) {
  const bundle = await getLatestResearchBundle(companyId);
  const facts =
    bundle?.problems.map((p) => `- ${p.statement}`).join("\n") ?? "(no research on file)";

  const ai = await getAIProvider();
  const systemPrompt = [
    "You draft a recommended reply to a prospect's email for a human to review and approve — you",
    "never send anything yourself. Keep it short, specific, and grounded only in the research given;",
    "never invent facts, pricing, or commitments. The body must be complete, ready-to-send prose —",
    "never include a bracketed placeholder like \"[Your Name]\"; if you sign off, sign as \"The Vertixes",
    "Global team\". Never propose or imply a specific date/time for a call/demo/meeting — no real",
    "availability has been confirmed, so invite them to suggest a time instead. Respond with JSON",
    "matching the given schema only.",
  ].join(" ");
  const userMessage = [
    `Company: ${companyName}`,
    `Their reply intent: ${intent}`,
    `Their reply: ${replyBody}`,
    "",
    "Known research facts:",
    facts,
  ].join("\n");

  const res = await ai.complete({
    task: "conversation.respond",
    systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    responseSchema: conversationResponseResultSchema,
  });
  return res.parsed!.recommendedResponse;
}

export interface ReplyDeps {
  classify: typeof classifyReply;
  draft: typeof draftResponse;
}

export const defaultReplyDeps: ReplyDeps = { classify: classifyReply, draft: draftResponse };

export interface InboundReplyInput {
  /** The Message-ID exactly as received (brackets included); the idempotency key. */
  rawMessageId: string;
  fromEmail: string;
  subject: string | null;
  body: string;
  receivedAt: Date;
  /** The outreach this reply was attributed to (by thread headers, sender address, or a person). */
  outreachId: string;
}

export type ReplyOutcome = { status: "processed"; escalated: boolean } | { status: "duplicate" } | { status: "no-outreach" };

/**
 * Turns an attributed human reply into a conversation message: classifies intent/sentiment, drafts a
 * recommended response, and escalates (rather than auto-sending anything) when confidence is low, the
 * intent is PRICE, or the body matches a legal-topic keyword. Safe to call twice for the same message.
 * Receiving mail, finding its thread and recording it all happen in inbox/sync.ts; this is the part that
 * interprets what the person said.
 */
export async function processHumanReply(input: InboundReplyInput, deps: ReplyDeps = defaultReplyDeps): Promise<ReplyOutcome> {
  const outreach = await db.outreach.findUnique({ where: { id: input.outreachId }, include: { contact: true, company: true } });
  if (!outreach) return { status: "no-outreach" };

  // Messages stored before M7 kept the Message-ID with its angle brackets; match either form.
  const bare = input.rawMessageId.replace(/^<|>$/g, "");
  const existing = await db.message.findFirst({ where: { externalMessageId: { in: [input.rawMessageId, bare, `<${bare}>`] } } });
  if (existing) return { status: "duplicate" };

  // Who wrote: the outreach's contact, else a contact with the sender's address, else any contact at the
  // company. The sender may be a colleague writing from a different address; the thread still belongs here.
  const contact =
    outreach.contact ??
    (await db.contact.findFirst({ where: { companyId: outreach.companyId, email: input.fromEmail } })) ??
    (await db.contact.findFirst({ where: { companyId: outreach.companyId } }));
  const contactName = contact?.name ?? input.fromEmail;

  const settings = await getConversationSettings();
  let conversation = await db.conversation.findUnique({ where: { outreachId: outreach.id } });
  if (!conversation) {
    conversation = await db.conversation.create({
      data: { outreachId: outreach.id, leadId: outreach.leadId, companyId: outreach.companyId, contactId: contact?.id },
    });
  }

  const classification = await deps.classify(input.body, input.subject, contactName);
  const decision = decideReply({
    intent: classification.intent,
    confidence: classification.confidence,
    body: input.body,
    legalKeywords: settings.legalKeywords,
    confidenceThreshold: settings.escalationConfidenceThreshold,
  });
  // The wording may override the classifier (a clear request to stop is always honoured).
  const intent = decision.intent;

  // A request to stop is never answered. For a meeting/demo request the real booking link is added.
  const draft = decision.unsubscribe ? null : await deps.draft(outreach.companyId, contactName, input.body, intent);
  const recommendedResponse = draft ? withBookingLink(draft, intent, getCalBookingUrl()) : null;

  await db.message.create({
    data: {
      conversationId: conversation.id,
      direction: "INBOUND",
      subject: input.subject,
      body: input.body,
      fromEmail: input.fromEmail,
      externalMessageId: input.rawMessageId,
      intent,
      sentiment: classification.sentiment,
      confidence: classification.confidence,
      recommendedResponse,
      receivedAt: input.receivedAt,
    },
  });

  await logActivity({
    companyId: outreach.companyId,
    leadId: outreach.leadId,
    type: "REPLY_RECEIVED",
    message: `Reply received from ${contactName} (${intent}, ${classification.confidence}% confidence)${decision.overriddenBy ? ` — the wording asks us to stop (${decision.overriddenBy})` : ""}.`,
  });

  let escalated = false;
  if (decision.unsubscribe) {
    await db.conversation.update({ where: { id: conversation.id }, data: { status: "UNSUBSCRIBED" } });
    await stopFollowUpsForOutreach(outreach.id, "Contact unsubscribed — never re-contacted.");
    // Address-level do-not-contact entry, enforced by SendGate (audit F-05). A mistaken entry can be removed
    // from the suppression list by a person.
    await addSuppression({
      email: input.fromEmail,
      reason: "UNSUBSCRIBED",
      source: decision.overriddenBy ? "reply-wording" : "reply-classified",
      note: decision.overriddenBy
        ? `Inbound reply asks us to stop (${decision.overriddenBy}); the classifier said ${classification.intent}.`
        : `Inbound reply classified UNSUBSCRIBE (${classification.confidence}% confidence).`,
    }).catch((err) => console.error("[suppression] could not record unsubscribe:", err instanceof Error ? err.message : err));
  }

  if (decision.escalate) {
    // The stop (if any) is already honoured above; escalation here makes sure a person sees it too, e.g. a
    // legal threat that comes with a request to stop. It never reopens a conversation that was unsubscribed.
    await db.conversation.update({
      where: { id: conversation.id },
      data: decision.unsubscribe
        ? { escalationReason: decision.escalationReason, escalatedAt: new Date() }
        : { status: "ESCALATED", escalationReason: decision.escalationReason, escalatedAt: new Date() },
    });
    await logActivity({
      companyId: outreach.companyId,
      leadId: outreach.leadId,
      type: "CONVERSATION_ESCALATED",
      message: `Conversation escalated for ${contactName}: ${decision.escalationReason}`,
    });
    escalated = true;
  } else if (!decision.unsubscribe) {
    await logActivity({
      companyId: outreach.companyId,
      leadId: outreach.leadId,
      type: "AI_RESPONSE_DRAFTED",
      message: `Recommended response drafted for ${contactName} — pending human approval.`,
    });
  }

  if (intent === "REFERRAL") await recordReferrals({ outreach, fromEmail: input.fromEmail, contactName, body: input.body, receivedAt: input.receivedAt });

  // A real reply is the real "stop on reply" signal: always stop remaining follow-ups for this outreach.
  await stopFollowUpsForOutreach(outreach.id, "A reply was received.");

  const lead = await db.lead.findUnique({ where: { id: outreach.leadId } });
  if (lead && !STOP_LEAD_STATUSES.has(lead.status) && lead.status !== "REPLIED") {
    await db.lead.update({ where: { id: outreach.leadId }, data: { status: "REPLIED" } });
  }

  return { status: "processed", escalated };
}

/** Stops everything still scheduled for an outreach (the first-email sequence and campaign follow-ups alike). */
export { stopFollowUpsForOutreach };

/**
 * A human approves (optionally editing) a recommended response and it
 * actually sends — mirrors Outreach's "Approve & Send". Creates a new
 * OUTBOUND Message rather than mutating the inbound one.
 */
export async function approveAndSendResponse(messageId: string, userId: string, overrideBody?: string) {
  const inboundMessage = await db.message.findUnique({
    where: { id: messageId },
    include: {
      conversation: { include: { company: true, contact: true, outreach: true } },
    },
  });
  if (!inboundMessage) throw new Error("Message not found");
  if (inboundMessage.direction !== "INBOUND") throw new Error("Only a recommended response to an inbound message can be sent.");

  const body = overrideBody ?? inboundMessage.recommendedResponse;
  if (!body) throw new Error("No recommended response to send.");

  // Same banned-phrase/placeholder gate Outreach uses — citedFactCount
  // isn't tracked for conversation replies, so pass a dummy 1 to skip
  // that specific sub-check and only enforce the phrase/placeholder gate.
  const quality = checkOutreachQuality(body, 1);
  if (quality.bannedPhraseHits.length > 0 || quality.hasPlaceholder) {
    throw new Error(
      quality.bannedPhraseHits.length > 0
        ? `Response failed the quality filter — generic phrase(s) found: ${quality.bannedPhraseHits.join(", ")}.`
        : "Response failed the quality filter — it contains an unfilled placeholder.",
    );
  }

  const { conversation } = inboundMessage;
  if (conversation.status === "UNSUBSCRIBED") {
    throw new Error("This contact has unsubscribed — sending is blocked.");
  }
  if (await hasUnsubscribed(conversation.companyId)) {
    throw new Error("This company has an unsubscribe on file — sending is blocked.");
  }
  // Reply to whoever actually wrote (a colleague or alias may have answered), else the contact on file.
  const to = inboundMessage.fromEmail ?? conversation.contact?.email;
  if (!to) {
    throw new Error("No email address to send to.");
  }

  const usingAccounts = await hasAnyEmailAccounts();
  if (!usingAccounts) {
    const { remaining } = await getDailySendUsage();
    if (remaining <= 0) {
      throw new Error("Today's daily send limit has been reached — try again once it resets.");
    }
  }

  const { provider: emailProvider, accountId } = await pickEmailProviderForSend();
  if (!emailProvider.isConfigured()) throw new EmailProviderNotConfiguredError();

  const replySubject = inboundMessage.subject
    ? /^re:/i.test(inboundMessage.subject.trim())
      ? inboundMessage.subject
      : `Re: ${inboundMessage.subject}`
    : "Re: your message";

  // Thread the reply under the message it answers, in every mail client.
  const parentId = normalizeMessageId(inboundMessage.externalMessageId);
  const parent = parentId ? await db.mailMessage.findFirst({ where: { messageId: parentId } }) : null;
  const headers = parentId
    ? buildReplyHeaders({ messageId: parentId, rawMessageId: parent?.rawMessageId ?? inboundMessage.externalMessageId, references: parent?.references ?? [] })
    : undefined;

  const sentResult = await sendViaGate({
    kind: "REPLY",
    to,
    companyId: conversation.companyId,
    approvedByUserId: userId,
    provider: emailProvider,
    message: { to, subject: replySubject, body, headers },
  });

  const sentAt = new Date();
  const outboundMessage = await db.message.create({
    data: {
      conversationId: conversation.id,
      direction: "OUTBOUND",
      subject: replySubject,
      body,
      // Our own Message-ID, so a reply to this reply threads back to the same conversation.
      externalMessageId: sentResult.messageId ?? null,
      sentById: userId,
      sentAt,
    },
  });

  // Feedback signal: did a person send the draft as written, or change it first?
  const original = inboundMessage.recommendedResponse ?? "";
  const edited = overrideBody !== undefined && overrideBody.trim() !== original.trim();
  await db.draftFeedback.create({
    data: { messageId: inboundMessage.id, intent: inboundMessage.intent, action: edited ? "EDITED" : "ACCEPTED", originalBody: original, finalBody: edited ? body : null, userId },
  });

  if (accountId) await recordAccountSend(accountId);
  else await recordDailySendUsage(1);
  await logActivity({
    companyId: conversation.companyId,
    leadId: conversation.leadId,
    type: "AI_RESPONSE_SENT",
    message: `Response sent to ${to}.`,
  });
  await audit({
    actor: "USER",
    userId,
    action: "reply.send",
    entityType: "Message",
    entityId: outboundMessage.id,
    detail: {
      inReplyToMessageId: messageId,
      to,
      edited: overrideBody !== undefined,
      emailAccountId: accountId ?? null,
    },
  });

  return outboundMessage;
}

export async function resolveConversation(id: string) {
  return db.conversation.update({ where: { id }, data: { status: "RESOLVED" } });
}

export function listConversations() {
  return db.conversation.findMany({
    orderBy: { updatedAt: "desc" },
    include: {
      company: true,
      contact: true,
      messages: { orderBy: { createdAt: "asc" } },
    },
  });
}

/** Owner addresses we send from, so a referral never "discovers" our own mailbox. */
async function ownAddresses(): Promise<string[]> {
  const accounts = await db.emailAccount.findMany({ select: { smtpFrom: true, smtpUser: true } });
  const raw = [process.env.SMTP_FROM, process.env.SMTP_USER, process.env.IMAP_USER, ...accounts.flatMap((a) => [a.smtpFrom, a.smtpUser])];
  return raw.flatMap((r) => (r ? [...r.matchAll(/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi)].map((m) => m[0].toLowerCase()) : []));
}

/**
 * Someone replied "talk to Sam, sam@x.com": record Sam as a contact, marked as stated in a reply and unverified,
 * with who referred them. Only addresses literally written in the reply are used, and nothing is sent: reaching
 * out to the new contact is still an outreach a person has to approve.
 */
async function recordReferrals(args: {
  outreach: { id: string; companyId: string; leadId: string };
  fromEmail: string;
  contactName: string;
  body: string;
  receivedAt: Date;
}) {
  const { outreach } = args;
  const known = (await db.contact.findMany({ where: { companyId: outreach.companyId }, select: { email: true } })).map((c) => c.email).filter((e): e is string => Boolean(e));
  const referrals = extractReferrals(args.body, { senderEmail: args.fromEmail, ownEmails: await ownAddresses(), knownEmails: known });
  for (const r of referrals) {
    const contact = await db.contact.create({ data: { companyId: outreach.companyId, name: r.name ?? "Referred contact", email: r.email } });
    await recordFact({
      entityType: "Contact",
      entityId: contact.id,
      field: "email",
      value: r.email,
      method: "INBOUND_REPLY",
      status: "UNVERIFIED",
      sourceName: `reply from ${args.contactName}`,
      note: `Referred by ${args.contactName} (${args.fromEmail}) in a reply received ${args.receivedAt.toISOString().slice(0, 10)} (outreach ${outreach.id}).`,
    });
    await logActivity({
      companyId: outreach.companyId,
      leadId: outreach.leadId,
      type: "NOTE",
      message: `${args.contactName} referred us to ${r.name ?? r.email}. They were added as an unverified contact; nothing has been sent to them.`,
    });
  }
}

/** A person decided not to send an AI-drafted reply. Recorded as feedback; the draft is cleared. */
export async function rejectResponse(messageId: string, userId: string, reason?: string) {
  const message = await db.message.findUnique({ where: { id: messageId } });
  if (!message || message.direction !== "INBOUND") throw new Error("Message not found");
  if (!message.recommendedResponse) throw new Error("There is no drafted response to dismiss.");
  await db.draftFeedback.create({
    data: { messageId, intent: message.intent, action: "REJECTED", originalBody: message.recommendedResponse, reason: reason?.trim() || null, userId },
  });
  await db.message.update({ where: { id: messageId }, data: { recommendedResponse: null } });
  await audit({ actor: "USER", userId, action: "reply.dismiss_draft", entityType: "Message", entityId: messageId, detail: { reason: reason ?? null } });
}
