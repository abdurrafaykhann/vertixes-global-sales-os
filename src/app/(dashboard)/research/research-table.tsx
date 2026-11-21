"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ResearchReportListRow } from "./research-type";
import { PAGE_STEP, ShowMore } from "@/components/ui/show-more";

export function ResearchTable() {
  const [reports, setReports] = useState<ResearchReportListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [shown, setShown] = useState(PAGE_STEP);

  useEffect(() => {
    fetch("/api/research/reports")
      .then((res) => res.json())
      .then((data) => setReports(data.reports ?? []))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-muted">Loading...</div>;

  if (reports.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
        No research run yet — start it from a lead&apos;s detail page.
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
      <table className="w-full text-sm min-w-[900px]">
        <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
          <tr>
            <th className="text-left font-medium px-4 py-3">Company</th>
            <th className="text-left font-medium px-4 py-3">Summary</th>
            <th className="text-left font-medium px-4 py-3">Problems</th>
            <th className="text-left font-medium px-4 py-3">Website Score</th>
            <th className="text-left font-medium px-4 py-3">Confidence</th>
            <th className="text-left font-medium px-4 py-3">Researched</th>
          </tr>
        </thead>
        <tbody>
          {reports.slice(0, shown).map((r) => {
            const leadId = r.company.leads[0]?.id;
            return (
              <tr key={r.id} className="border-t border-border hover:bg-surface/60">
                <td className="px-4 py-3">
                  {leadId ? (
                    <Link href={`/leads/${leadId}`} className="font-medium hover:text-accent">
                      {r.company.name}
                    </Link>
                  ) : (
                    <span className="font-medium">{r.company.name}</span>
                  )}
                  <div className="text-xs text-muted">
                    {[r.company.industry, r.company.location].filter(Boolean).join(" · ")}
                  </div>
                </td>
                <td className="px-4 py-3 text-muted max-w-sm truncate">{r.summary ?? "—"}</td>
                <td className="px-4 py-3 text-muted">{r.problems.length}</td>
                <td className="px-4 py-3 text-muted">
                  {r.websiteAudit?.overallScore != null ? `${r.websiteAudit.overallScore}/100` : "—"}
                </td>
                <td className="px-4 py-3 text-muted">
                  {r.researchConfidence != null ? `${r.researchConfidence}%` : "—"}
                </td>
                <td className="px-4 py-3 text-muted">{new Date(r.createdAt).toLocaleDateString()}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ShowMore total={reports.length} shown={shown} onMore={() => setShown((n) => n + PAGE_STEP * 2)} />
    </div>
  );
}
