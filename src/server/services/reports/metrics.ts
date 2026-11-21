import { db } from "@/server/db";
import { getSetting } from "../settings";
import { timeInStage, STAGE_ORDER } from "../crm/deals";
import { buildUsageReport, type PriceTable, type RunLike } from "./ai-cost";
import { countByBucket, pickGranularity, type DateRange, type Granularity, type SeriesPoint } from "./range";
import type { DealStage } from "@prisma/client";

/**
 * Report queries. Every number is a direct query over real rows (no rollups, no estimates), and each report is
 * split into a query that fetches facts and a pure function that aggregates them, so each can be checked against
 * a hand-calculated fixture. Where the data to answer something doesn't exist, the answer is null, never a guess.
 */

const REPLIED_PLUS = ["REPLIED", "QUALIFIED_CONVERSATION", "MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"];
const MEETING_PLUS = ["MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"];

export const rate = (num: number, den: number): number | null => (den === 0 ? null : num / den);

// ─────────────────────────────── activity over time ───────────────────────────────

export interface ActivitySeries {
  granularity: Granularity;
  series: { key: string; label: string; points: SeriesPoint[]; total: number }[];
}

export async function getActivitySeries(range: DateRange): Promise<ActivitySeries> {
  const g = pickGranularity(range);
  const between = { gte: range.from, lt: range.to };
  const [leads, firstEmails, followUps, replies, bounces, meetings] = await Promise.all([
    db.lead.findMany({ where: { createdAt: between }, select: { createdAt: true } }),
    db.outreach.findMany({ where: { status: "SENT", sentAt: between }, select: { sentAt: true } }),
    db.followUp.findMany({ where: { status: "SENT", sentAt: between }, select: { sentAt: true } }),
    db.message.findMany({ where: { direction: "INBOUND", OR: [{ receivedAt: between }, { receivedAt: null, createdAt: between }] }, select: { receivedAt: true, createdAt: true } }),
    db.outreach.findMany({ where: { bouncedAt: between }, select: { bouncedAt: true } }),
    db.meeting.findMany({ where: { createdAt: between }, select: { createdAt: true } }),
  ]);
  const mk = (key: string, label: string, dates: (Date | null)[]) => {
    const points = countByBucket(range, g, dates.filter((d): d is Date => d !== null));
    return { key, label, points, total: points.reduce((s, p) => s + p.value, 0) };
  };
  return {
    granularity: g,
    series: [
      mk("leads", "Leads added", leads.map((l) => l.createdAt)),
      mk("firstEmails", "First emails sent", firstEmails.map((o) => o.sentAt)),
      mk("followUps", "Follow-ups sent", followUps.map((f) => f.sentAt)),
      mk("replies", "Replies received", replies.map((m) => m.receivedAt ?? m.createdAt)),
      mk("bounces", "Permanent bounces", bounces.map((o) => o.bouncedAt)),
      mk("meetings", "Meetings created", meetings.map((m) => m.createdAt)),
    ],
  };
}

// ─────────────────────────────── funnel conversion ───────────────────────────────

export interface FunnelLead {
  researched: boolean;
  outreachSent: boolean;
  replied: boolean;
  meeting: boolean;
  won: boolean;
}

export interface FunnelStage {
  key: "added" | "researched" | "outreach" | "replied" | "meeting" | "won";
  label: string;
  count: number;
  /** Share of the PREVIOUS stage that got this far; null for the first stage or when the previous is empty. */
  fromPrevious: number | null;
  /** Share of all leads added. */
  fromStart: number | null;
}

/**
 * A funnel of the leads ADDED in the range (a cohort), counting a lead at every stage it reached or passed.
 * Counting "reached or later" keeps the funnel monotonic (a lead with a meeting also counts as having replied
 * even if the reply was never recorded), so a conversion can never exceed 100%.
 */
export function computeFunnel(leads: FunnelLead[]): FunnelStage[] {
  const reached = leads.map((l) => {
    const won = l.won;
    const meeting = l.meeting || won;
    const replied = l.replied || meeting;
    const outreach = l.outreachSent || replied;
    const researched = l.researched || outreach;
    return { researched, outreach, replied, meeting, won };
  });
  const counts = [
    ["added", "Leads added", leads.length],
    ["researched", "Researched", reached.filter((r) => r.researched).length],
    ["outreach", "Emailed", reached.filter((r) => r.outreach).length],
    ["replied", "Replied", reached.filter((r) => r.replied).length],
    ["meeting", "Meeting", reached.filter((r) => r.meeting).length],
    ["won", "Won", reached.filter((r) => r.won).length],
  ] as const;
  return counts.map(([key, label, count], i) => ({ key, label, count, fromPrevious: i === 0 ? null : rate(count, counts[i - 1][2]), fromStart: rate(count, counts[0][2]) }));
}

export async function getFunnel(range: DateRange): Promise<FunnelStage[]> {
  const leads = await db.lead.findMany({
    where: { createdAt: { gte: range.from, lt: range.to } },
    select: {
      status: true,
      researchStatus: true,
      outreaches: { where: { status: "SENT" }, select: { id: true, conversation: { select: { messages: { where: { direction: "INBOUND" }, select: { id: true }, take: 1 } } } } },
      meetings: { select: { id: true }, take: 1 },
      deals: { where: { stage: "WON" }, select: { id: true }, take: 1 },
    },
  });
  return computeFunnel(
    leads.map((l) => ({
      researched: l.researchStatus === "DONE",
      outreachSent: l.outreaches.length > 0,
      replied: REPLIED_PLUS.includes(l.status) || l.outreaches.some((o) => (o.conversation?.messages.length ?? 0) > 0),
      meeting: MEETING_PLUS.includes(l.status) || l.meetings.length > 0,
      won: l.status === "WON" || l.deals.length > 0,
    })),
  );
}

// ─────────────────────────── outreach performance and deliverability ───────────────────────────

export interface OutreachFact {
  angle: string | null;
  framework: string | null;
  emailAccountId: string | null;
  campaignId: string | null;
  bounced: boolean;
  replied: boolean;
  unsubscribed: boolean;
  autoReplied: boolean;
  meeting: boolean;
}

export interface PerformanceRow {
  key: string;
  label: string;
  sent: number;
  replied: number;
  bounced: number;
  unsubscribed: number;
  meetings: number;
  replyRate: number | null;
  bounceRate: number | null;
  meetingRate: number | null;
}

export function performanceBy(facts: OutreachFact[], keyOf: (f: OutreachFact) => string | null, labels: Map<string, string> = new Map()): PerformanceRow[] {
  const groups = new Map<string, OutreachFact[]>();
  for (const f of facts) {
    const k = keyOf(f);
    if (k !== null) groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  return [...groups.entries()]
    .map(([key, fs]) => {
      const sent = fs.length;
      const replied = fs.filter((f) => f.replied).length;
      const bounced = fs.filter((f) => f.bounced).length;
      const meetings = fs.filter((f) => f.meeting).length;
      return {
        key, label: labels.get(key) ?? key, sent, replied, bounced, unsubscribed: fs.filter((f) => f.unsubscribed).length, meetings,
        replyRate: rate(replied, sent), bounceRate: rate(bounced, sent), meetingRate: rate(meetings, sent),
      };
    })
    .sort((a, b) => b.sent - a.sent || a.label.localeCompare(b.label));
}

export type Dimension = "angle" | "framework" | "inbox" | "campaign";
export const DEFAULT_INBOX_KEY = "__default__";

export async function getOutreachFacts(range: DateRange): Promise<OutreachFact[]> {
  const rows = await db.outreach.findMany({
    where: { status: "SENT", sentAt: { gte: range.from, lt: range.to } },
    select: {
      id: true, angle: true, framework: true, emailAccountId: true, campaignId: true, bouncedAt: true,
      lead: { select: { meetings: { select: { id: true }, take: 1 }, status: true } },
      conversation: { select: { status: true, messages: { where: { direction: "INBOUND" }, select: { intent: true } } } },
    },
  });
  const autoReplied = new Set(
    (await db.mailMessage.findMany({ where: { kind: "AUTO_REPLY", outreachId: { in: rows.map((r) => r.id) } }, select: { outreachId: true } })).map((m) => m.outreachId),
  );
  return rows.map((o) => {
    const inbound = o.conversation?.messages ?? [];
    return {
      angle: o.angle, framework: o.framework, emailAccountId: o.emailAccountId, campaignId: o.campaignId,
      bounced: o.bouncedAt !== null,
      replied: inbound.length > 0,
      unsubscribed: inbound.some((m) => m.intent === "UNSUBSCRIBE") || o.conversation?.status === "UNSUBSCRIBED",
      autoReplied: autoReplied.has(o.id),
      meeting: o.lead.meetings.length > 0 || MEETING_PLUS.includes(o.lead.status),
    };
  });
}

export async function getPerformance(range: DateRange, dimension: Dimension): Promise<PerformanceRow[]> {
  const facts = await getOutreachFacts(range);
  if (dimension === "angle") return performanceBy(facts, (f) => f.angle);
  if (dimension === "framework") return performanceBy(facts, (f) => f.framework);
  if (dimension === "inbox") {
    const accounts = await db.emailAccount.findMany({ select: { id: true, label: true } });
    const labels = new Map(accounts.map((a) => [a.id, a.label]));
    labels.set(DEFAULT_INBOX_KEY, "Default mailbox (from settings)");
    return performanceBy(facts, (f) => f.emailAccountId ?? DEFAULT_INBOX_KEY, labels);
  }
  const campaigns = await db.outreachCampaign.findMany({ select: { id: true, name: true } });
  const labels = new Map(campaigns.map((c) => [c.id, c.name]));
  labels.set("__none__", "Not in a campaign");
  return performanceBy(facts, (f) => f.campaignId ?? "__none__", labels);
}

export interface DeliverabilityRow extends PerformanceRow {
  autoReplies: number;
}

/**
 * Deliverability per inbox, for FIRST emails (follow-ups don't record which inbox sent them). Spam complaints
 * aren't reported back to us by mailbox providers over IMAP, so that column is not tracked rather than zero.
 */
export async function getDeliverability(range: DateRange): Promise<{ rows: DeliverabilityRow[]; complaintsTracked: false }> {
  const facts = await getOutreachFacts(range);
  const base = await getPerformance(range, "inbox");
  const autoBy = new Map<string, number>();
  for (const f of facts) if (f.autoReplied) autoBy.set(f.emailAccountId ?? DEFAULT_INBOX_KEY, (autoBy.get(f.emailAccountId ?? DEFAULT_INBOX_KEY) ?? 0) + 1);
  return { rows: base.map((r) => ({ ...r, autoReplies: autoBy.get(r.key) ?? 0 })), complaintsTracked: false };
}

// ─────────────────────────────────── pipeline (deals) ───────────────────────────────────

export interface DealFact {
  stage: DealStage;
  valueMinor: number | null;
  createdAt: Date;
  closedAt: Date | null;
  history: { fromStage: DealStage | null; toStage: DealStage; changedAt: Date }[];
}

export interface PipelineReport {
  created: { count: number; valueMinor: number };
  won: { count: number; valueMinor: number };
  lost: { count: number };
  winRate: number | null;
  /** Average days a deal created in the range spent in each stage (null when none visited it). */
  avgDaysInStage: { stage: DealStage; days: number | null; deals: number }[];
}

export function computePipeline(deals: DealFact[], range: DateRange, now: Date): PipelineReport {
  const inRange = (d: Date | null) => d !== null && d.getTime() >= range.from.getTime() && d.getTime() < range.to.getTime();
  const created = deals.filter((d) => inRange(d.createdAt));
  const won = deals.filter((d) => d.stage === "WON" && inRange(d.closedAt));
  const lost = deals.filter((d) => d.stage === "LOST" && inRange(d.closedAt));
  const durations = created.map((d) => timeInStage(d.history, now));
  const avgDaysInStage = STAGE_ORDER.map((stage) => {
    const ms = durations.flatMap((ds) => ds.filter((x) => x.stage === stage).map((x) => x.ms));
    return { stage, deals: ms.length, days: ms.length ? ms.reduce((s, v) => s + v, 0) / ms.length / 86_400_000 : null };
  });
  return {
    created: { count: created.length, valueMinor: created.reduce((s, d) => s + (d.valueMinor ?? 0), 0) },
    won: { count: won.length, valueMinor: won.reduce((s, d) => s + (d.valueMinor ?? 0), 0) },
    lost: { count: lost.length },
    winRate: rate(won.length, won.length + lost.length),
    avgDaysInStage,
  };
}

export async function getPipeline(range: DateRange, now: Date = new Date()): Promise<PipelineReport> {
  const deals = await db.deal.findMany({
    where: { OR: [{ createdAt: { gte: range.from, lt: range.to } }, { closedAt: { gte: range.from, lt: range.to } }] },
    select: { stage: true, valueMinor: true, createdAt: true, closedAt: true, history: { select: { fromStage: true, toStage: true, changedAt: true } } },
  });
  return computePipeline(deals, range, now);
}

// ─────────────────────────────────────── AI usage ───────────────────────────────────────

export const AI_PRICES_KEY = "ai.prices";

export async function getAiUsage(range: DateRange) {
  const [runs, prices] = await Promise.all([
    db.aiRun.findMany({ where: { createdAt: { gte: range.from, lt: range.to } }, select: { task: true, provider: true, model: true, status: true, promptTokens: true, completionTokens: true, latencyMs: true }, take: 50_000 }),
    getSetting<PriceTable>(AI_PRICES_KEY, {}),
  ]);
  return buildUsageReport(runs as RunLike[], prices);
}
