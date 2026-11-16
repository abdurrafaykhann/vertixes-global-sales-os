"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { WorkflowRunRow } from "./workflow-type";

const STATUS_STYLES: Record<string, string> = {
  QUEUED: "bg-surface text-muted",
  RUNNING: "bg-warning/10 text-warning",
  COMPLETED: "bg-success/10 text-success",
  FAILED: "bg-danger/10 text-danger",
  CANCELLED: "bg-surface text-muted",
};

export function WorkflowsTable() {
  const [runs, setRuns] = useState<WorkflowRunRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/workflows")
      .then((res) => res.json())
      .then((data) => setRuns(data.runs ?? []))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-muted">Loading...</div>;

  if (runs.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
        No workflow runs yet — they&apos;re created automatically (e.g. Research, from a lead&apos;s detail page).
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
      <table className="w-full text-sm min-w-[900px]">
        <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
          <tr>
            <th className="text-left font-medium px-4 py-3">Company</th>
            <th className="text-left font-medium px-4 py-3">Type</th>
            <th className="text-left font-medium px-4 py-3">Status</th>
            <th className="text-left font-medium px-4 py-3">Stage</th>
            <th className="text-left font-medium px-4 py-3">Progress</th>
            <th className="text-left font-medium px-4 py-3">Executor</th>
            <th className="text-left font-medium px-4 py-3">Started</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id} className="border-t border-border hover:bg-surface/60">
              <td className="px-4 py-3">
                {r.lead ? (
                  <Link href={`/leads/${r.lead.id}`} className="font-medium hover:text-accent">
                    {r.company.name}
                  </Link>
                ) : (
                  <span className="font-medium">{r.company.name}</span>
                )}
                {r.retryCount > 0 && <span className="ml-2 text-xs text-muted">retry {r.retryCount}</span>}
              </td>
              <td className="px-4 py-3 text-muted">{r.workflowType.replaceAll("_", " ")}</td>
              <td className="px-4 py-3">
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLES[r.status]}`}>
                  {r.status}
                </span>
              </td>
              <td className="px-4 py-3 text-muted text-xs">{r.currentStage ?? "—"}</td>
              <td className="px-4 py-3 text-muted text-xs">{r.progress}%</td>
              <td className="px-4 py-3 text-muted text-xs">{r.n8nExecutionId ? "n8n" : "in-process"}</td>
              <td className="px-4 py-3 text-muted text-xs">{new Date(r.createdAt).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {runs.some((r) => r.status === "FAILED" && r.errorMessage) && (
        <div className="border-t border-border p-4 flex flex-col gap-1">
          <p className="text-xs text-muted uppercase tracking-wide">Recent failures</p>
          {runs
            .filter((r) => r.status === "FAILED" && r.errorMessage)
            .slice(0, 5)
            .map((r) => (
              <p key={r.id} className="text-xs text-danger">
                {r.company.name}: {r.errorMessage}
              </p>
            ))}
        </div>
      )}
    </div>
  );
}
