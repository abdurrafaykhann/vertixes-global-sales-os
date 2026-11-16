"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, CheckCircle2, MessagesSquare, Repeat, Send, TriangleAlert, type LucideIcon } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { StatTile } from "@/components/ui/stat-tile";

export interface Snapshot {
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

interface AttentionItem {
  key: string;
  count: number;
  icon: LucideIcon;
  tone: BadgeTone;
  text: string;
  cta: string;
  href: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What needs a person right now, most urgent first. Escalations outrank approvals outrank schedule items. */
export function attentionItems(d: Snapshot): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (d.escalatedConversations > 0)
    items.push({
      key: "escalated",
      count: d.escalatedConversations,
      icon: TriangleAlert,
      tone: "danger",
      text: `${plural(d.escalatedConversations, "conversation")} escalated for human review`,
      cta: "Review",
      href: "/conversations",
    });
  if (d.pendingOutreachApprovals > 0)
    items.push({
      key: "approvals",
      count: d.pendingOutreachApprovals,
      icon: Send,
      tone: "warning",
      text: `${plural(d.pendingOutreachApprovals, "outreach draft")} waiting for your approval`,
      cta: "Approve",
      href: "/outreach",
    });
  if (d.followUpsDueToday > 0)
    items.push({
      key: "followups",
      count: d.followUpsDueToday,
      icon: Repeat,
      tone: "info",
      text: `${plural(d.followUpsDueToday, "follow-up")} due today`,
      cta: "Open",
      href: "/followups",
    });
  if (d.meetingsToday > 0)
    items.push({
      key: "meetings",
      count: d.meetingsToday,
      icon: CalendarDays,
      tone: "accent",
      text: `${plural(d.meetingsToday, "meeting")} scheduled today`,
      cta: "View",
      href: "/meetings",
    });
  return items;
}

function ScoreMeter({ score }: { score: number }) {
  const pct = Math.max(0, Math.min(100, score));
  return (
    <div className="flex items-center gap-3">
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label="Opportunity score"
        className="h-2 flex-1 overflow-hidden rounded-full bg-surface"
      >
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-sm font-semibold tabular-nums">{score}</span>
      <span className="text-xs text-muted">/ 100</span>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading overview">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px]" />
        ))}
      </div>
      <Skeleton className="h-48" />
      <Skeleton className="h-40" />
    </div>
  );
}

export function OverviewPanel() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setFailed(false);
    fetch("/api/overview")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(setData)
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    load();
  }, [load]);

  if (loading) return <OverviewSkeleton />;
  if (failed || !data) {
    return (
      <Card>
        <EmptyState
          icon={TriangleAlert}
          title="Couldn't load the overview"
          description="The server didn't return the pipeline summary. Check your connection and try again."
          action={
            <Button variant="secondary" onClick={load}>
              Try again
            </Button>
          }
        />
      </Card>
    );
  }

  return <OverviewView data={data} />;
}

/** Pure presentation of a snapshot — no fetching, so every state can be rendered and tested with fixed data. */
export function OverviewView({ data }: { data: Snapshot }) {
  const attention = attentionItems(data);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Total leads" value={data.totalLeads} href="/leads" />
        <StatTile label="Active pipeline" value={data.activePipelineCount} href="/pipeline" />
        <StatTile label="Opportunities" value={data.newOpportunities} href="/opportunities" hint="New, last 7 days" />
        <StatTile label="Positive replies" value={data.recentReplies} href="/conversations" hint="Last 7 days" />      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Needs your attention" description="Most urgent first." />
          {attention.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="You're all caught up"
              description="No approvals, escalations or follow-ups are waiting on you."
            />
          ) : (
            <ul className="divide-y divide-border">
              {attention.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-surface"
                    >
                      <Badge tone={item.tone} className="h-7 min-w-7 justify-center gap-0 px-2 text-[13px] tabular-nums">
                        {item.count}
                      </Badge>
                      <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                      <span className="min-w-0 flex-1 text-sm">{item.text}</span>
                      <span className="flex shrink-0 items-center gap-1 text-[13px] font-medium text-accent">
                        {item.cta}
                        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Top opportunity" description="Highest-scoring lead from research." />
          {data.topOpportunity ? (
            <div className="flex flex-col gap-3 p-5">
              <div className="flex items-start justify-between gap-3">
                {data.topOpportunity.leadId ? (
                  <Link
                    href={`/leads/${data.topOpportunity.leadId}`}
                    className="text-[15px] font-semibold tracking-tight hover:text-accent"
                  >
                    {data.topOpportunity.companyName}
                  </Link>
                ) : (
                  <span className="text-[15px] font-semibold tracking-tight">{data.topOpportunity.companyName}</span>
                )}
                <Badge tone="accent">{data.topOpportunity.tier.replaceAll("_", " ").toLowerCase()}</Badge>
              </div>
              <ScoreMeter score={data.topOpportunity.totalScore} />
              {data.topOpportunity.reasoning && (
                <p className="text-[13px] leading-relaxed text-muted">{data.topOpportunity.reasoning}</p>
              )}
            </div>
          ) : (
            <EmptyState
              icon={MessagesSquare}
              title="No opportunities scored yet"
              description="Run Research on a lead to generate a scored opportunity."
              action={
                <Link href="/leads" className="text-[13px] font-medium text-accent hover:underline">
                  Go to leads
                </Link>
              }
            />
          )}
        </Card>
      </div>
    </div>
  );
}
