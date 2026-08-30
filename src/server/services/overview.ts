import { db } from "@/server/db";

/**
 * The "Daily AI Briefing" from docs/workflows.md §Daily AI Briefing —
 * a read/query feature computed live from current data each time the
 * page loads, never a stored artifact. Every count is a real query
 * against the same tables the rest of the app uses; nothing here is
 * estimated.
 */
export async function getOverviewSnapshot() {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(startOfToday);
  endOfToday.setDate(endOfToday.getDate() + 1);
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

  const [
    totalLeads,
    newOpportunities,
    pendingOutreachApprovals,
    escalatedConversations,
    followUpsDueToday,
    meetingsToday,
    recentReplies,
    topOpportunity,
  ] = await Promise.all([
    db.lead.count(),
    db.opportunity.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
    db.outreach.count({ where: { status: "PENDING_APPROVAL" } }),
    db.conversation.count({ where: { status: "ESCALATED" } }),
    db.followUp.count({ where: { status: "SCHEDULED", scheduledFor: { gte: startOfToday, lt: endOfToday } } }),
    db.meeting.count({
      where: { status: "SCHEDULED", scheduledFor: { gte: startOfToday, lt: endOfToday } },
    }),
    db.message.count({
      where: { direction: "INBOUND", intent: "INTERESTED", createdAt: { gte: sevenDaysAgo } },
    }),
    db.opportunity.findFirst({
      orderBy: { totalScore: "desc" },
      include: {
        company: true,
        researchReport: { include: { salesIntelligence: true, problems: { orderBy: { confidence: "desc" }, take: 1 } } },
      },
    }),
  ]);

  const funnelActive = await db.lead.groupBy({
    by: ["status"],
    _count: { _all: true },
    where: { status: { notIn: ["WON", "LOST"] } },
  });

  return {
    totalLeads,
    newOpportunities,
    pendingOutreachApprovals,
    escalatedConversations,
    followUpsDueToday,
    meetingsToday,
    recentReplies,
    activePipelineCount: funnelActive.reduce((sum, f) => sum + f._count._all, 0),
    topOpportunity: topOpportunity
      ? {
          id: topOpportunity.id,
          companyName: topOpportunity.company.name,
          leadId: topOpportunity.leadId,
          totalScore: topOpportunity.totalScore,
          tier: topOpportunity.tier,
          reasoning:
            topOpportunity.researchReport.salesIntelligence?.salesAngle ??
            topOpportunity.researchReport.problems[0]?.statement ??
            null,
        }
      : null,
  };
}
