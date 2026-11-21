import { db } from "@/server/db";
import type { EmailMessage, EmailProvider, EmailSendResult } from "@/server/providers/email-provider";
import { normalizeEmail, isValidEmail } from "@/lib/normalize";
import { audit } from "./audit";
import {
  appendFooter,
  buildFooter,
  buildListUnsubscribeHeaders,
  buildUnsubscribeUrl,
  getComplianceConfig,
  isComplianceConfigured,
} from "./compliance";
import { checkSuppressed, type SuppressionMatch } from "./suppression";
import { loadCampaignFacts, loadDefaultWindowFacts } from "./outreach-campaigns/gate-facts";
import { isKillSwitchOn } from "./outreach-campaigns/kill-switch";
import { isDemoSite } from "@/lib/demo-mode";

/**
 * SendGate — the single choke point every outbound email passes through (audit F-01,
 * F-05). It answers one question, "may this exact message go to this exact person
 * right now?", with a pure decision function (decideSend) so the rules are a table that
 * can be tested exhaustively, plus an async wrapper (sendViaGate) that loads the facts,
 * applies the compliance footer/headers, sends, and audits.
 *
 * Rules, in the order they are evaluated:
 *   1. INVALID_RECIPIENT              the address is not a syntactically valid email
 *      DEMO_SITE                     this deployment is the sample-data demo site (DEMO_MODE=true): it never
 *                                     sends any email, of any kind, to anyone
 *      DEMO_RECORD                   the company is seeded demo data: it is NEVER emailed, for any kind of mail,
 *                                     even if a person approved the message (demo contacts must not be able to
 *                                     reach a real inbox by accident)
 *   2. SUPPRESSED                     the address or its domain is on the do-not-contact list
 *   3. COMPANY_UNSUBSCRIBED           someone at this company already opted out
 *   4. NOT_APPROVED                   every OUTREACH, REPLY and FOLLOWUP needs a person's approval of THAT
 *                                     message (or, for a follow-up, of the wording it is filled into).
 *                                     There is no switch that relaxes this: unreviewed AI-written mail
 *                                     cannot be sent by any caller, configuration or flag.
 *   5. COMPLIANCE_NOT_CONFIGURED      OUTREACH/FOLLOWUP need a sender identity + postal address
 *                                     (a REPLY to someone who wrote to us carries no footer)
 *   6-8. Campaign rules (only for mail sent as part of an outreach campaign):
 *        CAMPAIGN_NOT_ACTIVE          the campaign is a draft, paused or completed
 *        OUTSIDE_SEND_WINDOW          not within the campaign's local sending days/hours
 *        CAMPAIGN_CAP_REACHED         the campaign's daily send cap is used up
 *   The global KILL_SWITCH is checked right after recipient validity: while it is on, no OUTREACH or
 *   FOLLOWUP leaves the system, whatever the campaign says. A REPLY to someone who wrote to us is unaffected.
 */

export type SendKind = "OUTREACH" | "REPLY" | "FOLLOWUP";

export type BlockCode =
  | "INVALID_RECIPIENT"
  | "DEMO_RECORD"
  | "DEMO_SITE"
  | "SUPPRESSED"
  | "COMPANY_UNSUBSCRIBED"
  | "NOT_APPROVED"
  | "COMPLIANCE_NOT_CONFIGURED"
  | "KILL_SWITCH"
  | "CAMPAIGN_NOT_ACTIVE"
  | "OUTSIDE_SEND_WINDOW"
  | "CAMPAIGN_CAP_REACHED";

/** What the campaign allows right now; present only when the message is part of a campaign. */
export interface CampaignFacts {
  status: "DRAFT" | "ACTIVE" | "PAUSED" | "COMPLETED";
  withinWindow: boolean;
  /** Sends still available under the campaign's daily cap. */
  capRemaining: number;
}

export interface GateFacts {
  kind: SendKind;
  recipientValid: boolean;
  suppression: SuppressionMatch | null;
  companyUnsubscribed: boolean;
  /** A signed-in human explicitly approved THIS message. */
  hasHumanApproval: boolean;
  complianceConfigured: boolean;
  /** This deployment is the sample-data demo site. Absent = it is not. */
  demoSite?: boolean;
  /** The message is addressed to a company flagged as demo data. Absent = not demo. */
  demoRecord?: boolean;
  /** The global outbound kill switch is on. Absent = off. */
  killSwitch?: boolean;
  campaign?: CampaignFacts | null;
}

export type GateDecision = { allowed: true } | { allowed: false; code: BlockCode; reason: string };

/** Pure decision table. No I/O. */
export function decideSend(f: GateFacts): GateDecision {
  if (!f.recipientValid) {
    return { allowed: false, code: "INVALID_RECIPIENT", reason: "The recipient is not a valid email address." };
  }
  if (f.demoSite) {
    return { allowed: false, code: "DEMO_SITE", reason: "Blocked: this is the sample-data demo site, which never sends email." };
  }
  if (f.demoRecord) {
    return { allowed: false, code: "DEMO_RECORD", reason: "Blocked: this is demo data, which is never emailed. Use a real lead to send." };
  }
  if (f.killSwitch && f.kind !== "REPLY") {
    return {
      allowed: false,
      code: "KILL_SWITCH",
      reason: "Blocked: the outbound kill switch is on. No outreach or follow-ups are sent until it is turned off.",
    };
  }
  if (f.suppression) {
    return {
      allowed: false,
      code: "SUPPRESSED",
      reason: `Blocked: this ${f.suppression.scope === "domain" ? "domain" : "address"} is on the do-not-contact list (${f.suppression.reason.toLowerCase().replace("_", " ")}).`,
    };
  }
  if (f.companyUnsubscribed) {
    return {
      allowed: false,
      code: "COMPANY_UNSUBSCRIBED",
      reason: "Blocked: this company has an unsubscribe on file — it is never re-contacted.",
    };
  }

  if (!f.hasHumanApproval) {
    return {
      allowed: false,
      code: "NOT_APPROVED",
      reason: "Blocked: this message has not been approved by a person.",
    };
  }

  if (f.kind !== "REPLY" && !f.complianceConfigured) {
    return {
      allowed: false,
      code: "COMPLIANCE_NOT_CONFIGURED",
      reason:
        "Blocked: set COMPLIANCE_SENDER_NAME and COMPLIANCE_POSTAL_ADDRESS so every outreach email carries your sender identity, postal address and an unsubscribe link.",
    };
  }
  if (f.campaign && f.kind !== "REPLY") {
    if (f.campaign.status !== "ACTIVE") {
      return {
        allowed: false,
        code: "CAMPAIGN_NOT_ACTIVE",
        reason: `Blocked: this campaign is ${f.campaign.status.toLowerCase()}, not active.`,
      };
    }
    if (!f.campaign.withinWindow) {
      return {
        allowed: false,
        code: "OUTSIDE_SEND_WINDOW",
        reason: "Blocked: it is outside this campaign's sending days and hours. It will be sent when the window opens.",
      };
    }
    if (f.campaign.capRemaining <= 0) {
      return {
        allowed: false,
        code: "CAMPAIGN_CAP_REACHED",
        reason: "Blocked: this campaign's daily send cap is reached. It will be sent after the cap resets.",
      };
    }
  }
  return { allowed: true };
}

export class SendBlockedError extends Error {
  constructor(
    public readonly code: BlockCode,
    reason: string,
  ) {
    super(reason);
    this.name = "SendBlockedError";
  }
}

export interface GateRequest {
  kind: SendKind;
  to: string;
  /** Used for the company-level unsubscribe check. */
  companyId?: string | null;
  /** The signed-in user who approved this exact message, if any. */
  approvedByUserId?: string | null;
  /** Set when the message is part of an outreach campaign; its status, window and cap are then enforced. */
  campaignId?: string | null;
  /** The moment to evaluate campaign windows and caps at. Defaults to now; tests and the scheduler pass it. */
  now?: Date;
  /** For scheduled mail outside any campaign: apply the default sending window (Settings). */
  defaultWindow?: boolean;
}

async function companyIsDemo(companyId: string | null | undefined): Promise<boolean> {
  if (!companyId) return false;
  const c = await db.company.findUnique({ where: { id: companyId }, select: { isDemo: true } });
  return c?.isDemo === true;
}

async function companyHasUnsubscribed(companyId: string | null | undefined): Promise<boolean> {
  if (!companyId) return false;
  const hit = await db.message.findFirst({
    where: { conversation: { companyId }, intent: "UNSUBSCRIBE" },
    select: { id: true },
  });
  return Boolean(hit);
}

/** Loads the facts and decides. Safe to call as a pre-flight (no side effects). */
export async function evaluateGate(req: GateRequest): Promise<GateDecision> {
  const to = normalizeEmail(req.to) ?? "";
  const recipientValid = isValidEmail(to);
  const [suppression, companyUnsubscribed] = recipientValid
    ? await Promise.all([checkSuppressed(to), companyHasUnsubscribed(req.companyId)])
    : [null, false];

  const demoRecord = await companyIsDemo(req.companyId);
  const [killSwitch, campaign] = await Promise.all([isKillSwitchOn(), req.campaignId ? loadCampaignFacts(req.campaignId, req.now) : req.defaultWindow ? loadDefaultWindowFacts(req.now) : Promise.resolve(null)]);

  return decideSend({
    kind: req.kind,
    recipientValid,
    suppression,
    companyUnsubscribed,
    demoRecord,
    demoSite: isDemoSite(),
    hasHumanApproval: Boolean(req.approvedByUserId),
    complianceConfigured: isComplianceConfigured(getComplianceConfig()),
    killSwitch,
    campaign,
  });
}

/** Throws SendBlockedError if the message may not be sent. No side effects besides the audit entry. */
export async function assertCanSend(req: GateRequest): Promise<void> {
  const decision = await evaluateGate(req);
  if (decision.allowed) return;
  await audit({
    actor: req.approvedByUserId ? "USER" : "SYSTEM",
    userId: req.approvedByUserId ?? null,
    action: "send.blocked",
    entityType: "Send",
    entityId: `${req.kind}:${normalizeEmail(req.to) ?? "invalid"}`,
    detail: { kind: req.kind, code: decision.code, companyId: req.companyId ?? null, campaignId: req.campaignId ?? null },
  });
  throw new SendBlockedError(decision.code, decision.reason);
}

/** Adds the compliance footer + one-click headers to OUTREACH/FOLLOWUP mail. REPLY is untouched. */
export function prepareMessage(kind: SendKind, message: EmailMessage): EmailMessage {
  if (kind === "REPLY") return message;
  const url = buildUnsubscribeUrl(message.to);
  const footer = buildFooter(getComplianceConfig(), url);
  return {
    ...message,
    body: appendFooter(message.body, footer),
    headers: { ...(message.headers ?? {}), ...buildListUnsubscribeHeaders(url) },
  };
}

/**
 * The only function in the app that may call EmailProvider.send. Re-checks the gate
 * immediately before sending (so a pre-flight that passed minutes ago can't be stale),
 * prepares the message, sends, and returns what was actually sent.
 */
export async function sendViaGate(
  req: GateRequest & { provider: EmailProvider; message: EmailMessage },
): Promise<EmailSendResult & { sentBody: string }> {
  await assertCanSend(req);
  const prepared = prepareMessage(req.kind, req.message);
  const result = await req.provider.send(prepared);
  return { ...result, sentBody: prepared.body };
}
