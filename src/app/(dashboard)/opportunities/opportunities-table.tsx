"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import type { OpportunityRow } from "./opportunity-type";
import { PAGE_STEP, ShowMore } from "@/components/ui/show-more";

const TIER_STYLES: Record<string, string> = {
  VERY_HIGH: "bg-success/10 text-success",
  HIGH: "bg-accent/10 text-accent",
  MEDIUM: "bg-warning/10 text-warning",
  LOW: "bg-danger/10 text-danger",
};

const TIER_LABELS: Record<string, string> = {
  VERY_HIGH: "Very High",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

const TIERS = ["ALL", "VERY_HIGH", "HIGH", "MEDIUM", "LOW"] as const;

const FACTORS: { key: keyof OpportunityRow; label: string }[] = [
  { key: "businessFitScore", label: "Business Fit" },
  { key: "problemSeverityScore", label: "Problem Severity" },
  { key: "solutionFitScore", label: "Solution Fit" },
  { key: "budgetPotentialScore", label: "Budget Potential" },
  { key: "evidenceConfidenceScore", label: "Evidence Confidence" },
  { key: "contactabilityScore", label: "Contactability" },
];

export function OpportunitiesTable() {
  const [opportunities, setOpportunities] = useState<OpportunityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tierFilter, setTierFilter] = useState<(typeof TIERS)[number]>("ALL");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE_STEP);

  useEffect(() => {
    fetch("/api/opportunities")
      .then((res) => res.json())
      .then((data) => setOpportunities(data.opportunities ?? []))
      .finally(() => setLoading(false));
  }, []);

  const filtered =
    tierFilter === "ALL" ? opportunities : opportunities.filter((o) => o.tier === tierFilter);

  if (loading) {
    return <div className="text-sm text-muted">Loading opportunities...</div>;
  }

  if (opportunities.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
        No opportunities scored yet — run research on a lead to generate one.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        {TIERS.map((t) => (
          <button
            key={t}
            onClick={() => setTierFilter(t)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium border ${
              tierFilter === t ? "border-accent text-accent bg-accent/10" : "border-border-strong text-muted"
            }`}
          >
            {t === "ALL" ? "All" : TIER_LABELS[t]}
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
        <table className="w-full text-sm min-w-[900px]">
          <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left font-medium px-4 py-3">Company</th>
              <th className="text-left font-medium px-4 py-3">Top Problem</th>
              <th className="text-left font-medium px-4 py-3">Primary Solution</th>
              <th className="text-left font-medium px-4 py-3">Score</th>
              <th className="text-left font-medium px-4 py-3">Tier</th>
              <th className="text-left font-medium px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, shown).map((o) => (
              <Fragment key={o.id}>
                <tr className="border-t border-border">
                  <td className="px-4 py-3">
                    <div className="font-medium">{o.company.name}</div>
                    <div className="text-xs text-muted">
                      {[o.company.industry, o.company.location].filter(Boolean).join(" · ")}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted max-w-xs truncate">
                    {o.researchReport.problems[0]?.statement ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-muted">
                    {o.primarySolutionMatch
                      ? `${o.primarySolutionMatch.agent.name} (${o.primarySolutionMatch.matchScore}%)`
                      : "—"}
                  </td>
                  <td className="px-4 py-3 font-medium">{o.totalScore}/100</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${TIER_STYLES[o.tier]}`}
                    >
                      {TIER_LABELS[o.tier]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => setExpanded(expanded === o.id ? null : o.id)}
                      className="text-xs text-accent"
                    >
                      {expanded === o.id ? "Hide" : "Details"}
                    </button>
                  </td>
                </tr>
                {expanded === o.id && (
                  <tr className="border-t border-border bg-surface/50">
                    <td colSpan={6} className="px-4 py-4">
                      <div className="grid grid-cols-2 gap-6">
                        <div className="flex flex-col gap-1.5">
                          <div className="text-xs font-medium text-muted mb-1">Score breakdown</div>
                          {FACTORS.map((f) => (
                            <div key={f.key} className="flex items-center gap-2 text-xs">
                              <span className="w-36 text-muted shrink-0">{f.label}</span>
                              <div className="flex-1 h-1.5 rounded-full bg-border overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-accent"
                                  style={{ width: `${o[f.key] as number}%` }}
                                />
                              </div>
                              <span className="w-8 text-right font-medium">{o[f.key] as number}</span>
                            </div>
                          ))}
                        </div>
                        <div className="flex flex-col gap-3 text-xs">
                          {o.primarySolutionMatch && (
                            <div>
                              <div className="font-medium text-muted mb-1">Primary solution reasoning</div>
                              <p>{o.primarySolutionMatch.reasoning}</p>
                            </div>
                          )}
                          {o.researchReport.salesIntelligence && (
                            <div>
                              <div className="font-medium text-muted mb-1">Sales angle</div>
                              <p>{o.researchReport.salesIntelligence.salesAngle}</p>
                              <p className="text-muted mt-1">
                                CTA: {o.researchReport.salesIntelligence.recommendedCta}
                              </p>
                            </div>
                          )}
                          {o.leadId && (
                            <Link href={`/leads/${o.leadId}`} className="text-accent font-medium">
                              View full research →
                            </Link>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        <ShowMore total={filtered.length} shown={shown} onMore={() => setShown((n) => n + PAGE_STEP * 2)} />
      </div>
    </div>
  );
}
