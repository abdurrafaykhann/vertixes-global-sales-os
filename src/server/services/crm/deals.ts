import type { DealStage, Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { audit } from "../audit";
import { logActivity } from "../activity";

/**
 * Deals: a value attached to a lead, moving through stages. Every change of stage is written to a history
 * table, so "how long did this sit in Proposal?" and "what share of deals reach Won?" can be answered after
 * the fact from stored facts rather than guessed.
 */

export const OPEN_STAGES: DealStage[] = ["QUALIFYING", "PROPOSAL", "NEGOTIATION"];
export const CLOSED_STAGES: DealStage[] = ["WON", "LOST"];
export const STAGE_ORDER: DealStage[] = ["QUALIFYING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"];
export const STAGE_LABEL: Record<DealStage, string> = { QUALIFYING: "Qualifying", PROPOSAL: "Proposal", NEGOTIATION: "Negotiation", WON: "Won", LOST: "Lost" };

// ───────────────────────────── pure helpers ─────────────────────────────

export interface StageEvent {
  fromStage: DealStage | null;
  toStage: DealStage;
  changedAt: Date;
}

export interface StageDuration {
  stage: DealStage;
  /** Whole milliseconds spent in the stage (so far, for the current one). */
  ms: number;
  current: boolean;
}

/** How long a deal spent in each stage, from its history. A stage visited twice is summed. */
export function timeInStage(history: StageEvent[], now: Date): StageDuration[] {
  const events = [...history].sort((a, b) => a.changedAt.getTime() - b.changedAt.getTime());
  const out = new Map<DealStage, StageDuration>();
  events.forEach((e, i) => {
    const end = events[i + 1]?.changedAt ?? now;
    const ms = Math.max(0, end.getTime() - e.changedAt.getTime());
    const cur = i === events.length - 1;
    const prev = out.get(e.toStage);
    out.set(e.toStage, { stage: e.toStage, ms: (prev?.ms ?? 0) + ms, current: cur || Boolean(prev?.current) });
  });
  return [...out.values()];
}

export interface PipelineSummary {
  openCount: number;
  openValueMinor: number;
  wonCount: number;
  wonValueMinor: number;
  lostCount: number;
  /** Won / (Won + Lost), or null when nothing has closed yet. */
  winRate: number | null;
  byStage: { stage: DealStage; count: number; valueMinor: number }[];
}

export function summarizePipeline(deals: { stage: DealStage; valueMinor: number | null }[]): PipelineSummary {
  const byStage = STAGE_ORDER.map((stage) => {
    const ds = deals.filter((d) => d.stage === stage);
    return { stage, count: ds.length, valueMinor: ds.reduce((s, d) => s + (d.valueMinor ?? 0), 0) };
  });
  const sum = (stages: DealStage[]) => byStage.filter((b) => stages.includes(b.stage)).reduce((s, b) => ({ c: s.c + b.count, v: s.v + b.valueMinor }), { c: 0, v: 0 });
  const open = sum(OPEN_STAGES);
  const won = sum(["WON"]);
  const lost = sum(["LOST"]);
  return {
    openCount: open.c, openValueMinor: open.v, wonCount: won.c, wonValueMinor: won.v, lostCount: lost.c,
    winRate: won.c + lost.c === 0 ? null : won.c / (won.c + lost.c),
    byStage,
  };
}

/** £1,234.50 from whole minor units. Never a float in storage; only formatted at the edge. */
export function formatMoney(valueMinor: number | null | undefined, currency = "GBP"): string {
  if (valueMinor == null) return "No value set";
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(valueMinor / 100);
}

// ───────────────────────────── persistence ─────────────────────────────

export class DealError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DealError";
  }
}

export interface DealInput {
  name: string;
  valueMinor?: number | null;
  currency?: string;
  expectedCloseOn?: Date | null;
  ownerId?: string | null;
}

function validate(i: Partial<DealInput>) {
  if (i.name !== undefined && !i.name.trim()) throw new DealError("A deal needs a name.");
  if (i.valueMinor != null && (!Number.isInteger(i.valueMinor) || i.valueMinor < 0)) throw new DealError("The value must be a whole number of pence/cents, zero or more.");
  if (i.currency !== undefined && !/^[A-Z]{3}$/.test(i.currency)) throw new DealError("The currency must be a 3-letter code like GBP.");
}

export async function createDeal(leadId: string, input: DealInput, userId: string | null) {
  validate(input);
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, companyId: true } });
  if (!lead) throw new DealError("Lead not found.");
  const deal = await db.deal.create({
    data: {
      name: input.name.trim(), leadId, companyId: lead.companyId, valueMinor: input.valueMinor ?? null, currency: input.currency ?? "GBP",
      expectedCloseOn: input.expectedCloseOn ?? null, ownerId: input.ownerId ?? userId,
      history: { create: { fromStage: null, toStage: "QUALIFYING", changedById: userId } },
    },
  });
  await audit({ actor: "USER", userId, action: "deal.create", entityType: "Deal", entityId: deal.id, detail: { leadId } });
  await logActivity({ companyId: lead.companyId, leadId, type: "NOTE", message: `Deal "${deal.name}" opened.`, actorUserId: userId });
  return deal;
}

export async function updateDeal(id: string, input: Partial<DealInput>, userId: string | null) {
  validate(input);
  const data: Prisma.DealUpdateInput = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.valueMinor !== undefined) data.valueMinor = input.valueMinor;
  if (input.currency !== undefined) data.currency = input.currency;
  if (input.expectedCloseOn !== undefined) data.expectedCloseOn = input.expectedCloseOn;
  if (input.ownerId !== undefined) data.owner = input.ownerId ? { connect: { id: input.ownerId } } : { disconnect: true };
  const deal = await db.deal.update({ where: { id }, data });
  await audit({ actor: "USER", userId, action: "deal.update", entityType: "Deal", entityId: id });
  return deal;
}

/** Moves a deal to another stage and records it. Closing (Won/Lost) stamps closedAt; reopening clears it. */
export async function changeDealStage(id: string, stage: DealStage, userId: string | null, now: Date = new Date()) {
  const deal = await db.deal.findUnique({ where: { id } });
  if (!deal) throw new DealError("Deal not found.");
  if (deal.stage === stage) throw new DealError(`The deal is already in ${STAGE_LABEL[stage]}.`);
  const closing = CLOSED_STAGES.includes(stage);
  const [updated] = await db.$transaction([
    db.deal.update({ where: { id }, data: { stage, closedAt: closing ? now : null } }),
    db.dealStageHistory.create({ data: { dealId: id, fromStage: deal.stage, toStage: stage, changedById: userId, changedAt: now } }),
  ]);
  await audit({ actor: "USER", userId, action: "deal.stage", entityType: "Deal", entityId: id, detail: { from: deal.stage, to: stage } });
  await logActivity({ companyId: deal.companyId, leadId: deal.leadId, type: "NOTE", message: `Deal "${deal.name}" moved from ${STAGE_LABEL[deal.stage]} to ${STAGE_LABEL[stage]}.`, actorUserId: userId });
  return updated;
}

export async function deleteDeal(id: string, userId: string | null) {
  await db.deal.delete({ where: { id } });
  await audit({ actor: "USER", userId, action: "deal.delete", entityType: "Deal", entityId: id });
}

export function listDealsForLead(leadId: string) {
  return db.deal.findMany({ where: { leadId }, orderBy: { createdAt: "desc" }, include: { history: { orderBy: { changedAt: "asc" } }, owner: { select: { id: true, name: true } } } });
}

export async function getPipelineSummary(): Promise<PipelineSummary> {
  return summarizePipeline(await db.deal.findMany({ select: { stage: true, valueMinor: true } }));
}
