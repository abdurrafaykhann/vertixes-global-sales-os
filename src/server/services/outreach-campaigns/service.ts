import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import type { CampaignInput } from "@/lib/validation/outreach-campaigns";
import { audit } from "../audit";
import { getComplianceConfig, isComplianceConfigured } from "../compliance";
import { logActivity } from "../activity";
import { previewAudience } from "./audience";
import { templateFingerprint, validateSteps, validateWindow, type StepInput } from "./policy";

/** A request that is wrong in a way the person can fix; carries every problem at once. */
export class CampaignValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(problems.join(" "));
    this.name = "CampaignValidationError";
  }
}

function validateInput(input: CampaignInput): void {
  const problems = [
    ...validateWindow({ timezone: input.timezone, days: input.sendDays, startHour: input.windowStartHour, endHour: input.windowEndHour }),
    ...validateSteps(input.steps as StepInput[]),
  ];
  if (problems.length) throw new CampaignValidationError(problems);
}

const stepFields = (s: CampaignInput["steps"][number], keep?: { hash: string | null; by: string | null; at: Date | null }) => ({
  stepIndex: s.stepIndex,
  dayOffset: s.dayOffset,
  approvalMode: s.approvalMode,
  subjectTemplate: s.approvalMode === "PRE_APPROVED_TEMPLATE" ? (s.subjectTemplate ?? null) : null,
  bodyTemplate: s.approvalMode === "PRE_APPROVED_TEMPLATE" ? (s.bodyTemplate ?? null) : null,
  // An approval survives an edit only if the wording is byte-for-byte what was approved.
  templateApprovedHash: keep?.hash ?? null,
  templateApprovedById: keep?.by ?? null,
  templateApprovedAt: keep?.at ?? null,
});

export async function createOutreachCampaign(input: CampaignInput, userId: string | null) {
  validateInput(input);
  const campaign = await db.outreachCampaign.create({
    data: {
      name: input.name,
      audience: input.audience as Prisma.InputJsonValue,
      timezone: input.timezone,
      sendDays: input.sendDays,
      windowStartHour: input.windowStartHour,
      windowEndHour: input.windowEndHour,
      dailyCap: input.dailyCap,
      createdById: userId,
      steps: { create: input.steps.map((s) => stepFields(s)) },
    },
    include: { steps: true },
  });
  await audit({ actor: "USER", userId, action: "outreach_campaign.create", entityType: "OutreachCampaign", entityId: campaign.id, detail: { name: campaign.name } });
  return campaign;
}

/** Edits are only allowed while the campaign isn't sending (draft or paused). */
export async function updateOutreachCampaign(id: string, input: CampaignInput, userId: string | null) {
  validateInput(input);
  const existing = await db.outreachCampaign.findUnique({ where: { id }, include: { steps: true } });
  if (!existing) throw new Error("Campaign not found.");
  if (existing.status === "ACTIVE") throw new CampaignValidationError(["Pause the campaign before editing it."]);
  if (existing.status === "COMPLETED") throw new CampaignValidationError(["A completed campaign can't be edited."]);

  const updated = await db.$transaction(async (tx) => {
    await tx.sequenceStep.deleteMany({ where: { campaignId: id } });
    await tx.sequenceStep.createMany({
      data: input.steps.map((s) => {
        const old = existing.steps.find((o) => o.stepIndex === s.stepIndex);
        const sameWording =
          old?.templateApprovedHash &&
          s.approvalMode === "PRE_APPROVED_TEMPLATE" &&
          templateFingerprint(s.subjectTemplate ?? "", s.bodyTemplate ?? "") === old.templateApprovedHash;
        return {
          campaignId: id,
          ...stepFields(s, sameWording ? { hash: old!.templateApprovedHash, by: old!.templateApprovedById, at: old!.templateApprovedAt } : undefined),
        };
      }),
    });
    return tx.outreachCampaign.update({
      where: { id },
      data: {
        name: input.name,
        audience: input.audience as Prisma.InputJsonValue,
        timezone: input.timezone,
        sendDays: input.sendDays,
        windowStartHour: input.windowStartHour,
        windowEndHour: input.windowEndHour,
        dailyCap: input.dailyCap,
      },
      include: { steps: { orderBy: { stepIndex: "asc" } } },
    });
  });
  await audit({ actor: "USER", userId, action: "outreach_campaign.update", entityType: "OutreachCampaign", entityId: id });
  return updated;
}

export function listOutreachCampaigns() {
  return db.outreachCampaign.findMany({
    orderBy: { createdAt: "desc" },
    include: { steps: { orderBy: { stepIndex: "asc" } }, _count: { select: { outreaches: true, followUps: true } } },
  });
}

export function getOutreachCampaign(id: string) {
  return db.outreachCampaign.findUnique({ where: { id }, include: { steps: { orderBy: { stepIndex: "asc" } } } });
}

/** A person approves the exact wording of a template step. Any later edit to the wording voids this. */
export async function approveStepTemplate(campaignId: string, stepIndex: number, userId: string) {
  const step = await db.sequenceStep.findUnique({ where: { campaignId_stepIndex: { campaignId, stepIndex } } });
  if (!step) throw new Error("Step not found.");
  if (step.approvalMode !== "PRE_APPROVED_TEMPLATE" || !step.subjectTemplate || !step.bodyTemplate) {
    throw new CampaignValidationError(["Only a pre-approved template step has a template to approve."]);
  }
  const updated = await db.sequenceStep.update({
    where: { id: step.id },
    data: {
      templateApprovedHash: templateFingerprint(step.subjectTemplate, step.bodyTemplate),
      templateApprovedById: userId,
      templateApprovedAt: new Date(),
    },
  });
  await audit({
    actor: "USER",
    userId,
    action: "outreach_campaign.approve_template",
    entityType: "SequenceStep",
    entityId: step.id,
    detail: { campaignId, stepIndex, subject: step.subjectTemplate },
  });
  return updated;
}

/** Template steps whose current wording has not been approved by a person. */
export function unapprovedTemplateSteps(steps: { stepIndex: number; approvalMode: string; subjectTemplate: string | null; bodyTemplate: string | null; templateApprovedHash: string | null }[]): number[] {
  return steps
    .filter(
      (s) =>
        s.approvalMode === "PRE_APPROVED_TEMPLATE" &&
        s.templateApprovedHash !== templateFingerprint(s.subjectTemplate ?? "", s.bodyTemplate ?? ""),
    )
    .map((s) => s.stepIndex);
}

async function assertCanActivate(campaign: { id: string; steps: Parameters<typeof unapprovedTemplateSteps>[0] }) {
  const problems: string[] = [];
  const pending = unapprovedTemplateSteps(campaign.steps);
  if (pending.length) problems.push(`Approve the wording of step${pending.length > 1 ? "s" : ""} ${pending.join(", ")} before launching.`);
  if (!isComplianceConfigured(getComplianceConfig())) {
    problems.push("Set COMPLIANCE_SENDER_NAME and COMPLIANCE_POSTAL_ADDRESS first: every email carries them, and nothing would send without them.");
  }
  if (problems.length) throw new CampaignValidationError(problems);
}

export async function launchOutreachCampaign(id: string, userId: string) {
  const campaign = await db.outreachCampaign.findUnique({ where: { id }, include: { steps: true } });
  if (!campaign) throw new Error("Campaign not found.");
  if (campaign.status !== "DRAFT") throw new CampaignValidationError([`Only a draft can be launched (this one is ${campaign.status.toLowerCase()}).`]);
  await assertCanActivate(campaign);

  const preview = await previewAudience(campaign.audience as never, { excludeCampaignId: id });
  if (preview.eligible.length === 0) {
    throw new CampaignValidationError(["No one in this audience can be emailed yet. Check the audience preview for why."]);
  }

  const updated = await db.outreachCampaign.update({ where: { id }, data: { status: "ACTIVE", launchedAt: new Date(), pausedAt: null, pauseReason: null } });
  await audit({ actor: "USER", userId, action: "outreach_campaign.launch", entityType: "OutreachCampaign", entityId: id, detail: { eligible: preview.eligible.length } });
  await logActivity({ type: "NOTE", message: `Outreach campaign "${campaign.name}" launched (${preview.eligible.length} eligible).` });
  return updated;
}

export async function pauseOutreachCampaign(id: string, userId: string | null, reason?: string) {
  const campaign = await db.outreachCampaign.findUnique({ where: { id } });
  if (!campaign) throw new Error("Campaign not found.");
  if (campaign.status !== "ACTIVE") throw new CampaignValidationError(["Only an active campaign can be paused."]);
  const updated = await db.outreachCampaign.update({ where: { id }, data: { status: "PAUSED", pausedAt: new Date(), pauseReason: reason?.trim() || null } });
  await audit({ actor: userId ? "USER" : "SYSTEM", userId, action: "outreach_campaign.pause", entityType: "OutreachCampaign", entityId: id, detail: { reason: reason ?? null } });
  return updated;
}

export async function resumeOutreachCampaign(id: string, userId: string) {
  const campaign = await db.outreachCampaign.findUnique({ where: { id }, include: { steps: true } });
  if (!campaign) throw new Error("Campaign not found.");
  if (campaign.status !== "PAUSED") throw new CampaignValidationError(["Only a paused campaign can be resumed."]);
  await assertCanActivate(campaign);
  const updated = await db.outreachCampaign.update({ where: { id }, data: { status: "ACTIVE", pausedAt: null, pauseReason: null } });
  await audit({ actor: "USER", userId, action: "outreach_campaign.resume", entityType: "OutreachCampaign", entityId: id });
  return updated;
}

/** Ends a campaign for good: nothing further is drafted or sent, and pending follow-ups are stopped. */
export async function completeOutreachCampaign(id: string, userId: string) {
  const campaign = await db.outreachCampaign.findUnique({ where: { id } });
  if (!campaign) throw new Error("Campaign not found.");
  if (campaign.status === "COMPLETED") return campaign;
  const [updated] = await db.$transaction([
    db.outreachCampaign.update({ where: { id }, data: { status: "COMPLETED" } }),
    db.followUp.updateMany({
      where: { campaignId: id, status: "SCHEDULED" },
      data: { status: "STOPPED", stoppedReason: "The campaign was ended." },
    }),
  ]);
  await audit({ actor: "USER", userId, action: "outreach_campaign.complete", entityType: "OutreachCampaign", entityId: id });
  return updated;
}
