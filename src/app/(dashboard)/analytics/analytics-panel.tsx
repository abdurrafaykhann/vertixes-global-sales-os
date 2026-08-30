"use client";

import { useEffect, useState } from "react";
import { leadStatusLabel } from "@/lib/lead-status";

interface Snapshot {
  funnel: { status: string; count: number }[];
  rates: {
    total: number;
    outreachSent: number;
    replied: number;
    meetingsPlus: number;
    won: number;
    lost: number;
    replyRate: number | null;
    meetingRate: number | null;
    closeRate: number | null;
  };
  agentPerformance: { id: string; name: string; status: string; recommended: number; avgMatchScore: number | null; wins: number }[];
  campaigns: { id: string; name: string; total: number; opportunities: number; won: number }[];
  industries: { industry: string; total: number; won: number }[];
  revenue: { wonCount: number; trackedCount: number; trackedTotal: number; hasAnyData: boolean };
}

function Bar({ value, max, label, sub }: { value: number; max: number; label: string; sub?: string }) {
  const pct = max > 0 ? Math.max((value / max) * 100, value > 0 ? 2 : 0) : 0;
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="w-40 shrink-0 text-muted truncate">{label}</span>
      <div className="flex-1 h-4 bg-surface rounded overflow-hidden">
        <div className="h-full bg-accent rounded" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-20 shrink-0 text-right">
        {value}
        {sub ? <span className="text-muted"> {sub}</span> : ""}
      </span>
    </div>
  );
}

function RateCard({ label, value, detail }: { label: string; value: number | null; detail: string }) {
  return (
    <div className="rounded-lg border border-border p-4">
      <div className="text-xs text-muted uppercase tracking-wider">{label}</div>
      <div className="text-lg font-semibold mt-1">{value === null ? "—" : `${value}%`}</div>
      <div className="text-xs text-muted mt-1">{detail}</div>
    </div>
  );
}

export function AnalyticsPanel() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/analytics")
      .then((res) => res.json())
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-muted">Loading...</div>;
  if (!data) return <div className="text-sm text-danger">Could not load analytics.</div>;

  const funnelMax = Math.max(...data.funnel.map((f) => f.count), 1);
  const campaignMax = Math.max(...data.campaigns.map((c) => c.total), 1);
  const industryMax = Math.max(...data.industries.map((i) => i.total), 1);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-3 gap-4">
        <RateCard
          label="Reply rate"
          value={data.rates.replyRate}
          detail={`${data.rates.replied} replied / ${data.rates.outreachSent} sent`}
        />
        <RateCard
          label="Meeting rate"
          value={data.rates.meetingRate}
          detail={`${data.rates.meetingsPlus} reached meeting+ / ${data.rates.replied} replied`}
        />
        <RateCard
          label="Close rate"
          value={data.rates.closeRate}
          detail={`${data.rates.won} won / ${data.rates.won + data.rates.lost} decided`}
        />
      </div>

      <div className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-medium mb-3">Funnel</h2>
        <div className="flex flex-col gap-2">
          {data.funnel.map((f) => (
            <Bar key={f.status} value={f.count} max={funnelMax} label={leadStatusLabel(f.status)} />
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-medium mb-1">Agent performance</h2>
        <p className="text-xs text-muted mb-3">
          How often each agent was the top-recommended solution, and how many of those opportunities closed Won.
        </p>
        {data.agentPerformance.length === 0 ? (
          <p className="text-sm text-muted">No agent has been recommended in a research run yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {data.agentPerformance.map((a) => (
              <Bar
                key={a.id}
                value={a.recommended}
                max={Math.max(...data.agentPerformance.map((x) => x.recommended), 1)}
                label={a.name}
                sub={`recommended · avg match ${a.avgMatchScore ?? "—"}% · ${a.wins} won`}
              />
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-lg border border-border p-4">
          <h2 className="text-sm font-medium mb-3">By campaign</h2>
          {data.campaigns.length === 0 ? (
            <p className="text-sm text-muted">No campaigns yet.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {data.campaigns.map((c) => (
                <Bar key={c.id} value={c.total} max={campaignMax} label={c.name} sub={`leads · ${c.won} won`} />
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-border p-4">
          <h2 className="text-sm font-medium mb-3">By industry</h2>
          {data.industries.length === 0 ? (
            <p className="text-sm text-muted">No leads yet.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {data.industries.slice(0, 10).map((i) => (
                <Bar key={i.industry} value={i.total} max={industryMax} label={i.industry} sub={`leads · ${i.won} won`} />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-medium mb-1">Revenue & ROI</h2>
        <p className="text-xs text-muted mb-3">
          {data.revenue.wonCount} lead{data.revenue.wonCount === 1 ? "" : "s"} marked Won.
        </p>
        {data.revenue.hasAnyData ? (
          <p className="text-sm">
            ${data.revenue.trackedTotal.toLocaleString()} tracked across {data.revenue.trackedCount} won deal
            {data.revenue.trackedCount === 1 ? "" : "s"} with an estimated-revenue value on file.
          </p>
        ) : (
          <p className="text-sm text-muted">
            No deal-value data on file for any Won lead — revenue isn&apos;t fabricated here. Add an estimated
            revenue figure to a company to have it reflected.
          </p>
        )}
        <p className="text-xs text-muted mt-2">
          Cost/ROI metrics aren&apos;t shown — this system doesn&apos;t track ad spend or per-lead cost anywhere
          yet, so a ROI number here would be invented rather than real.
        </p>
      </div>
    </div>
  );
}
