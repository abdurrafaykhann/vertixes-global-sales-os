"use client";

import { useEffect, useState } from "react";

interface JobResultEntry {
  leadId: string;
  companyName: string;
  ok: boolean;
  error: string | null;
}

interface Job {
  id: string;
  kind: "RESEARCH" | "QUALIFY" | "AUTO_PIPELINE" | "ENRICH";
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";
  totalCount: number;
  processedCount: number;
  succeededCount: number;
  failedCount: number;
  results: JobResultEntry[] | null;
  etaSeconds: number | null;
  createdAt: string;
  completedAt: string | null;
}

const KIND_LABELS: Record<Job["kind"], string> = {
  RESEARCH: "Research",
  QUALIFY: "Qualify",
  ENRICH: "Enrich contact details",
  AUTO_PIPELINE: "Full pipeline (qualify → research → draft outreach)",
};

const STATUS_STYLES: Record<Job["status"], string> = {
  QUEUED: "bg-muted/10 text-muted",
  RUNNING: "bg-accent/10 text-accent",
  COMPLETED: "bg-success/10 text-success",
  FAILED: "bg-danger/10 text-danger",
};

function formatEta(seconds: number | null): string {
  if (seconds == null) return "estimating...";
  if (seconds <= 0) return "almost done";
  if (seconds < 60) return `~${seconds}s remaining`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `~${minutes} min remaining`;
  return `~${(minutes / 60).toFixed(1)} hr remaining`;
}

export function JobsView() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const res = await fetch("/api/jobs");
      if (cancelled || !res.ok) return;
      const data = await res.json();
      setJobs(data.jobs ?? []);
      setLoading(false);
    }

    load();
    const interval = setInterval(load, 4000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function cancelJob(id: string) {
    if (!window.confirm("Cancel this job? Leads already processed keep their results — only the ones not reached yet are left undone.")) return;
    const res = await fetch(`/api/jobs/${id}/cancel`, { method: "POST" });
    if (!res.ok) return;
    const data = await res.json();
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...data.job } : j)));
  }

  return (
    <div className="flex flex-col gap-6 p-8 max-w-4xl">
      <div>
        <h1 className="text-xl font-semibold">Background Jobs</h1>
        <p className="text-sm text-muted mt-1">
          Bulk actions from the AI Assistant or Command Center (Research, Qualify, or the full
          pipeline) run here, one lead at a time, entirely on the server — they keep going even if
          you close this tab or your laptop. Refresh any time to check progress.
        </p>
      </div>

      {loading && <p className="text-sm text-muted">Loading...</p>}
      {!loading && jobs.length === 0 && (
        <p className="text-sm text-muted">No background jobs yet.</p>
      )}

      <div className="flex flex-col gap-3">
        {jobs.map((job) => {
          const pct = job.totalCount > 0 ? Math.round((job.processedCount / job.totalCount) * 100) : 0;
          const isOpen = expanded.has(job.id);
          const failedResults = (job.results ?? []).filter((r) => !r.ok);

          return (
            <div key={job.id} className="rounded-lg border border-border bg-surface-raised p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">{KIND_LABELS[job.kind]}</p>
                  <p className="text-xs text-muted mt-0.5">
                    {new Date(job.createdAt).toLocaleString()} · {job.totalCount} lead(s)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLES[job.status]}`}>
                    {job.status}
                  </span>
                  {(job.status === "RUNNING" || job.status === "QUEUED") && (
                    <button
                      onClick={() => cancelJob(job.id)}
                      className="text-xs text-danger hover:underline"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-3 w-full h-1.5 rounded-full bg-surface overflow-hidden">
                <div className="h-full bg-accent transition-all" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1 text-xs text-muted">
                {job.processedCount} of {job.totalCount} done · {job.succeededCount} succeeded
                {job.failedCount > 0 ? `, ${job.failedCount} failed` : ""}
                {job.status === "RUNNING" || job.status === "QUEUED" ? ` · ${formatEta(job.etaSeconds)}` : ""}
              </p>

              {failedResults.length > 0 && (
                <div className="mt-2">
                  <button onClick={() => toggle(job.id)} className="text-xs text-accent hover:underline">
                    {isOpen ? "Hide" : "Show"} {failedResults.length} failure{failedResults.length === 1 ? "" : "s"}
                  </button>
                  {isOpen && (
                    <ul className="mt-1 text-xs text-danger flex flex-col gap-0.5">
                      {failedResults.map((r) => (
                        <li key={r.leadId}>
                          {r.companyName}: {r.error}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
