"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface QueueEntry {
  opportunityId: string;
  leadId: string | null;
  companyName: string;
  priorityScore: number;
  priority: "HIGH" | "MEDIUM" | "LOW";
  whyNow: string;
  recommendedAction: "RESEARCH_MORE" | "GENERATE_EMAIL" | "REVIEW" | "FOLLOW_UP";
  outreachStatus: string | null;
}

const PRIORITY_STYLES: Record<string, string> = {
  HIGH: "bg-danger/10 text-danger",
  MEDIUM: "bg-warning/10 text-warning",
  LOW: "bg-surface text-muted",
};

const ACTION_LABELS: Record<string, string> = {
  RESEARCH_MORE: "Research more",
  GENERATE_EMAIL: "Generate email",
  REVIEW: "Review draft",
  FOLLOW_UP: "Follow up",
};

/**
 * "See prioritized prospects → understand why → generate → review →
 * approve" — the queue that comes before the drafts table below it.
 * See docs/workflows.md §Outreach queue.
 */
export function OutreachQueuePanel({ onGenerated }: { onGenerated: () => void }) {
  const [queue, setQueue] = useState<QueueEntry[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);

  const load = useCallback(async () => {
    const res = await fetch("/api/outreach/queue");
    const data = await res.json();
    setQueue(data.queue ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  async function generate(opportunityId: string) {
    setBusyId(opportunityId);
    await fetch("/api/outreach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ opportunityId }),
    });
    setBusyId(null);
    load();
    onGenerated();
  }

  if (!queue) return <div className="text-sm text-muted">Loading queue...</div>;

  return (
    <div className="rounded-lg border border-border bg-surface-raised">
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-3"
      >
        <div className="text-left">
          <div className="text-sm font-medium">Prioritized prospects</div>
          <p className="text-xs text-muted mt-0.5">
            Ranked by opportunity score, evidence confidence, decision-maker relevance, solution fit,
            and urgency — no email exists for these yet, or one needs attention.
          </p>
        </div>
        <span className="text-xs text-muted shrink-0 ml-3">{expanded ? "Hide" : `${queue.length} prospects`}</span>
      </button>
      {expanded && (
        <div className="border-t border-border divide-y divide-border">
          {queue.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted">Nothing in the queue right now.</p>
          ) : (
            queue.slice(0, 25).map((q) => (
              <div key={q.opportunityId} className="flex items-center gap-3 px-4 py-3">
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${PRIORITY_STYLES[q.priority]}`}>
                  {q.priority}
                </span>
                <div className="flex-1 min-w-0">
                  {q.leadId ? (
                    <Link href={`/leads/${q.leadId}`} className="text-sm font-medium hover:text-accent">
                      {q.companyName}
                    </Link>
                  ) : (
                    <span className="text-sm font-medium">{q.companyName}</span>
                  )}
                  <p className="text-xs text-muted truncate">{q.whyNow}</p>
                </div>
                <span className="text-xs text-muted shrink-0">{ACTION_LABELS[q.recommendedAction]}</span>
                {q.recommendedAction === "GENERATE_EMAIL" ? (
                  <button
                    onClick={() => generate(q.opportunityId)}
                    disabled={busyId === q.opportunityId}
                    className="shrink-0 rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
                  >
                    {busyId === q.opportunityId ? "Generating..." : "Generate"}
                  </button>
                ) : q.leadId ? (
                  <Link
                    href={`/leads/${q.leadId}`}
                    className="shrink-0 rounded-md border border-border-strong px-3 py-1.5 text-xs text-muted"
                  >
                    Open
                  </Link>
                ) : null}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
