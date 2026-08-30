"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface Snapshot {
  totalLeads: number;
  newOpportunities: number;
  pendingOutreachApprovals: number;
  escalatedConversations: number;
  followUpsDueToday: number;
  meetingsToday: number;
  recentReplies: number;
  activePipelineCount: number;
  topOpportunity: {
    id: string;
    companyName: string;
    leadId: string | null;
    totalScore: number;
    tier: string;
    reasoning: string | null;
  } | null;
}

function Stat({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link href={href} className="rounded-lg border border-border p-4 hover:border-accent transition-colors">
      <div className="text-xs text-muted uppercase tracking-wider">{label}</div>
      <div className="text-2xl font-semibold mt-1">{value}</div>
    </Link>
  );
}

export function OverviewPanel() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/overview")
      .then((res) => res.json())
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-muted">Loading...</div>;
  if (!data) return <div className="text-sm text-danger">Could not load overview.</div>;

  const priorities = [
    data.pendingOutreachApprovals > 0
      ? `${data.pendingOutreachApprovals} outreach draft${data.pendingOutreachApprovals === 1 ? "" : "s"} waiting on your approval`
      : null,
    data.escalatedConversations > 0
      ? `${data.escalatedConversations} conversation${data.escalatedConversations === 1 ? "" : "s"} escalated for review`
      : null,
    data.followUpsDueToday > 0 ? `${data.followUpsDueToday} follow-up${data.followUpsDueToday === 1 ? "" : "s"} due today` : null,
    data.meetingsToday > 0 ? `${data.meetingsToday} meeting${data.meetingsToday === 1 ? "" : "s"} scheduled today` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-4 gap-4">
        <Stat label="Total leads" value={data.totalLeads} href="/leads" />
        <Stat label="Active pipeline" value={data.activePipelineCount} href="/pipeline" />
        <Stat label="New opportunities (7d)" value={data.newOpportunities} href="/opportunities" />
        <Stat label="Positive replies (7d)" value={data.recentReplies} href="/conversations" />
      </div>

      <div className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-medium mb-3">Today&apos;s priorities</h2>
        {priorities.length === 0 ? (
          <p className="text-sm text-muted">Nothing urgent right now.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {priorities.map((p) => (
              <li key={p} className="text-sm flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
                {p}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-medium mb-3">Top opportunity</h2>
        {data.topOpportunity ? (
          <div className="text-sm">
            <div className="flex items-center justify-between">
              {data.topOpportunity.leadId ? (
                <Link href={`/leads/${data.topOpportunity.leadId}`} className="font-medium hover:text-accent">
                  {data.topOpportunity.companyName}
                </Link>
              ) : (
                <span className="font-medium">{data.topOpportunity.companyName}</span>
              )}
              <span className="text-xs text-muted">
                {data.topOpportunity.totalScore}/100 · {data.topOpportunity.tier.replace("_", " ")}
              </span>
            </div>
            {data.topOpportunity.reasoning && (
              <p className="text-muted mt-2">{data.topOpportunity.reasoning}</p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">No opportunities scored yet — run Research on a lead to generate one.</p>
        )}
      </div>
    </div>
  );
}
