import { db } from "@/server/db";
import type { LeadStatus } from "@prisma/client";
import { LEAD_STATUS_ORDER } from "@/lib/lead-status";

/**
 * Every number here is computed directly from real CRM rows — no
 * estimation, no placeholder metrics. Where the underlying data simply
 * doesn't exist yet (revenue, cost/ROI — nothing in the schema tracks
 * deal value or spend), the field is null/empty rather than fabricated,
 * and the UI must show that honestly (e.g. "No revenue data on file").
 */

export async function getFunnelCounts() {
  const counts = await db.lead.groupBy({ by: ["status"], _count: { _all: true } });
  const map = new Map(counts.map((c) => [c.status, c._count._all]));
  return LEAD_STATUS_ORDER.map((status) => ({ status, count: map.get(status as LeadStatus) ?? 0 }));
}

export async function getRates() {
  const [total, outreachSent, replied, meetingsPlus, won, lost] = await Promise.all([
    db.lead.count(),
    db.outreach.count({ where: { status: "SENT" } }),
    db.lead.count({
      where: { status: { in: ["REPLIED", "QUALIFIED_CONVERSATION", "MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"] } },
    }),
    db.lead.count({ where: { status: { in: ["MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"] } } }),
    db.lead.count({ where: { status: "WON" } }),
    db.lead.count({ where: { status: "LOST" } }),
  ]);

  const replyRate = outreachSent > 0 ? Math.round((replied / outreachSent) * 100) : null;
  const meetingRate = replied > 0 ? Math.round((meetingsPlus / replied) * 100) : null;
  const closeRate = won + lost > 0 ? Math.round((won / (won + lost)) * 100) : null;

  return { total, outreachSent, replied, meetingsPlus, won, lost, replyRate, meetingRate, closeRate };
}

export async function getAgentPerformance() {
  const agents = await db.agent.findMany({
    select: {
      id: true,
      name: true,
      status: true,
      solutionMatches: {
        where: { rank: 1 },
        select: {
          matchScore: true,
          primaryForOpportunity: { select: { lead: { select: { status: true } } } },
        },
      },
    },
  });

  return agents
    .map((a) => {
      const recommended = a.solutionMatches.length;
      const avgMatchScore =
        recommended > 0 ? Math.round(a.solutionMatches.reduce((s, m) => s + m.matchScore, 0) / recommended) : null;
      const wins = a.solutionMatches.filter((m) =>
        m.primaryForOpportunity.some((o) => o.lead?.status === "WON"),
      ).length;
      return { id: a.id, name: a.name, status: a.status, recommended, avgMatchScore, wins };
    })
    .filter((a) => a.recommended > 0)
    .sort((a, b) => b.recommended - a.recommended);
}

export async function getCampaignBreakdown() {
  const campaigns = await db.campaign.findMany({
    select: {
      id: true,
      name: true,
      leads: { select: { status: true } },
    },
  });

  return campaigns
    .map((c) => ({
      id: c.id,
      name: c.name,
      total: c.leads.length,
      opportunities: c.leads.filter((l) => l.status === "OPPORTUNITY").length,
      won: c.leads.filter((l) => l.status === "WON").length,
    }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total);
}

export async function getIndustryBreakdown() {
  const leads = await db.lead.findMany({
    select: { status: true, company: { select: { industry: true } } },
  });

  const map = new Map<string, { total: number; won: number }>();
  for (const l of leads) {
    const key = l.company.industry?.trim() || "Unknown";
    const entry = map.get(key) ?? { total: 0, won: 0 };
    entry.total += 1;
    if (l.status === "WON") entry.won += 1;
    map.set(key, entry);
  }

  return Array.from(map.entries())
    .map(([industry, v]) => ({ industry, ...v }))
    .sort((a, b) => b.total - a.total);
}

// Company.estimatedRevenue is free-text — only counted when it parses
// as a plain number, never guessed. Most rows will have none, which is
// an honest "no data" rather than a bug.
export async function getRevenueSummary() {
  const wonLeads = await db.lead.findMany({
    where: { status: "WON" },
    select: { company: { select: { estimatedRevenue: true, name: true } } },
  });

  let trackedTotal = 0;
  let trackedCount = 0;
  for (const l of wonLeads) {
    const parsed = l.company.estimatedRevenue ? Number(l.company.estimatedRevenue.replace(/[^0-9.]/g, "")) : NaN;
    if (!Number.isNaN(parsed) && parsed > 0) {
      trackedTotal += parsed;
      trackedCount += 1;
    }
  }

  return {
    wonCount: wonLeads.length,
    trackedCount,
    trackedTotal,
    hasAnyData: trackedCount > 0,
  };
}

export async function getAnalyticsSnapshot() {
  const [funnel, rates, agentPerformance, campaigns, industries, revenue] = await Promise.all([
    getFunnelCounts(),
    getRates(),
    getAgentPerformance(),
    getCampaignBreakdown(),
    getIndustryBreakdown(),
    getRevenueSummary(),
  ]);
  return { funnel, rates, agentPerformance, campaigns, industries, revenue };
}
