import { db } from "@/server/db";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { getAllInboxProviders } from "@/server/providers/get-email-inbox-provider";
import { pickEmailProviderForSend } from "@/server/providers/get-email-provider";
import { EmailProviderNotConfiguredError } from "@/server/providers/email-provider";
import { hasAnyEmailAccounts, recordAccountSend } from "./email-accounts";
import { getLatestResearchBundle } from "./research-retrieval";
import { getConversationSettings, getDailySendUsage, recordDailySendUsage } from "./settings";
import { logActivity } from "./activity";
import { audit } from "./audit";
import { sendViaGate } from "./send-gate";
import { addSuppression } from "./suppression";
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

async function classifyReply(body: string, subject: string | null, companyName: string) {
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

function matchesLegalKeyword(text: string, keywords: string[]): string | null {
  const lower = text.toLowerCase();
  return keywords.find((k) => lower.includes(k.toLowerCase())) ?? null;
}

// Deterministic backstop, not a replacement for the prompt instruction
// above — a classifier can still miss a pricing question mixed in with
// other content (observed in testing: a reply reading mostly as
// "interested" but asking "what's the pricing?" got classified as
// INTERESTED). Escalation for pricing is a hard requirement, so it
// can't rely on the model alone.
const PRICE_KEYWORDS = ["price", "pricing", "cost", "quote", "how much", "budget", "rate card"];

function mentionsPricing(text: string): boolean {
  const lower = text.toLowerCase();
  return PRICE_KEYWORDS.some((k) => lower.includes(k));
}

/**
 * Polls the configured inbox for unseen replies, matches each to a
 * Contact/Outreach by sender email, classifies intent/sentiment,
 * drafts a recommended response, and escalates rather than auto-sends
 * when confidence is low, the intent is PRICE, or the body matches a
 * legal-topic keyword. No background job runner exists yet (same
 * limitation as the FollowUp engine) — call this from a manually-
 * triggered route for now.
 */
export async function checkInboxAndClassify() {
  const inboxes = await getAllInboxProviders();
  const messages = (await Promise.all(inboxes.map((inbox) => inbox.fetchUnseenMessages()))).flat();

  let processed = 0;
  let escalated = 0;
  let unmatched = 0;
  const settings = await getConversationSettings();

  for (const email of messages) {
    const contact = await db.contact.findFirst({ where: { email: email.fromEmail } });
    if (!contact) {
      unmatched++;
      continue; // can't attribute this reply to a known contact — don't guess
    }

    const outreach = await db.outreach.findFirst({
      where: { companyId: contact.companyId, status: "SENT" },
      orderBy: { sentAt: "desc" },
    });
    if (!outreach) {
      unmatched++;
      continue;
    }

    const existingByExternalId = await db.message.findUnique({
      where: { externalMessageId: email.externalMessageId },
    });
    if (existingByExternalId) continue; // already processed (re-run safety)

    let conversation = await db.conversation.findUnique({ where: { outreachId: outreach.id } });
    if (!conversation) {
      conversation = await db.conversation.create({
        data: {
          outreachId: outreach.id,
          leadId: outreach.leadId,
          companyId: outreach.companyId,
          contactId: contact.id,
        },
      });
    }

    const classification = await classifyReply(email.body, email.subject, contact.name);
    const legalHit = matchesLegalKeyword(email.body, settings.legalKeywords);
    const priceMentioned = classification.intent === "PRICE" || mentionsPricing(email.body);
    const mustEscalate =
      classification.confidence < settings.escalationConfidenceThreshold || priceMentioned || Boolean(legalHit);

    const recommendedResponse =
      classification.intent === "UNSUBSCRIBE" ? null : await draftResponse(outreach.companyId, contact.name, email.body, classification.intent);

    await db.message.create({
      data: {
        conversationId: conversation.id,
        direction: "INBOUND",
        subject: email.subject,
        body: email.body,
        fromEmail: email.fromEmail,
        externalMessageId: email.externalMessageId,
        intent: classification.intent,
        sentiment: classification.sentiment,
        confidence: classification.confidence,
        recommendedResponse,
        receivedAt: email.receivedAt,
      },
    });

    await logActivity({
      companyId: outreach.companyId,
      leadId: outreach.leadId,
      type: "REPLY_RECEIVED",
      message: `Reply received from ${contact.name} (${classification.intent}, ${classification.confidence}% confidence).`,
    });

    if (classification.intent === "UNSUBSCRIBE") {
      await db.conversation.update({
        where: { id: conversation.id },
        data: { status: "UNSUBSCRIBED" },
      });
      await stopFollowUpsForOutreach(outreach.id, "Contact unsubscribed — never re-contacted.");
      // Address-level do-not-contact entry, enforced by SendGate (audit F-05). The reply was
      // AI-classified, so a mistaken entry can be removed from the suppression list by a person.
      await addSuppression({
        email: email.fromEmail,
        reason: "UNSUBSCRIBED",
        source: "reply-classified",
        note: `Inbound reply classified UNSUBSCRIBE (${classification.confidence}% confidence).`,
      }).catch((err) => console.error("[suppression] could not record unsubscribe:", err instanceof Error ? err.message : err));
    } else if (mustEscalate) {
      const reason = legalHit
        ? `Legal-topic keyword matched: "${legalHit}".`
        : priceMentioned
          ? "Pricing question — requires human judgment."
          : `Low classification confidence (${classification.confidence}%).`;
      await db.conversation.update({
        where: { id: conversation.id },
        data: { status: "ESCALATED", escalationReason: reason, escalatedAt: new Date() },
      });
      await logActivity({
        companyId: outreach.companyId,
        leadId: outreach.leadId,
        type: "CONVERSATION_ESCALATED",
        message: `Conversation escalated for ${contact.name}: ${reason}`,
      });
      escalated++;
    } else {
      await logActivity({
        companyId: outreach.companyId,
        leadId: outreach.leadId,
        type: "AI_RESPONSE_DRAFTED",
        message: `Recommended response drafted for ${contact.name} — pending human approval.`,
      });
    }

    // A real reply is the real "stop on reply" signal — always stop
    // remaining follow-ups for this outreach, escalated or not.
    await stopFollowUpsForOutreach(outreach.id, "A reply was received.");

    const lead = await db.lead.findUnique({ where: { id: outreach.leadId } });
    if (lead && !STOP_LEAD_STATUSES.has(lead.status) && lead.status !== "REPLIED") {
      await db.lead.update({ where: { id: outreach.leadId }, data: { status: "REPLIED" } });
    }

    processed++;
  }

  return { processed, escalated, unmatched, total: messages.length };
}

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
  if (!conversation.contact?.email) {
    throw new Error("No contact email on file to send to.");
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

  await sendViaGate({
    kind: "REPLY",
    to: conversation.contact.email,
    companyId: conversation.companyId,
    approvedByUserId: userId,
    provider: emailProvider,
    message: { to: conversation.contact.email, subject: replySubject, body },
  });

  const sentAt = new Date();
  const outboundMessage = await db.message.create({
    data: {
      conversationId: conversation.id,
      direction: "OUTBOUND",
      subject: replySubject,
      body,
      sentById: userId,
      sentAt,
    },
  });

  if (accountId) await recordAccountSend(accountId);
  else await recordDailySendUsage(1);
  await logActivity({
    companyId: conversation.companyId,
    leadId: conversation.leadId,
    type: "AI_RESPONSE_SENT",
    message: `Response sent to ${conversation.contact.email}.`,
  });
  await audit({
    actor: "USER",
    userId,
    action: "reply.send",
    entityType: "Message",
    entityId: outboundMessage.id,
    detail: {
      inReplyToMessageId: messageId,
      to: conversation.contact.email,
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
