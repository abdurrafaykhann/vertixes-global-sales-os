"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ResearchReportView } from "./research-report-view";
import type { ResearchReportRow, WorkflowRunRow } from "./research-types";
import { Skeleton } from "@/components/ui/skeleton";

const STAGES = [
  { label: "Research queued", threshold: 0 },
  { label: "Website analyzed", threshold: 30 },
  { label: "Business information collected", threshold: 45 },
  { label: "AI analysis", threshold: 65 },
  { label: "Evidence collected", threshold: 78 },
  { label: "Problems identified", threshold: 90 },
  { label: "Matching solutions", threshold: 94 },
  { label: "Building sales intelligence", threshold: 97 },
  { label: "Research complete", threshold: 100 },
];

function StageChecklist({ job }: { job: WorkflowRunRow }) {
  const effectiveProgress = job.status === "COMPLETED" ? 100 : job.progress;
  const nextStageIndex = STAGES.findIndex((s) => s.threshold > effectiveProgress);

  return (
    <div className="flex flex-col gap-1.5">
      {STAGES.map((stage, i) => {
        const done = stage.threshold <= effectiveProgress && (stage.threshold > 0 || job.status !== "QUEUED");
        const isCurrent = job.status === "RUNNING" && i === nextStageIndex;

        return (
          <div key={stage.label} className="flex items-center gap-2 text-sm">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                done ? "bg-success" : isCurrent ? "bg-accent animate-pulse" : "bg-border"
              }`}
            />
            <span className={done ? "text-foreground" : "text-muted"}>{stage.label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ResearchPanel({ leadId, companyId }: { leadId: string; companyId: string }) {
  const [job, setJob] = useState<WorkflowRunRow | null | undefined>(undefined);
  const [report, setReport] = useState<ResearchReportRow | null>(null);
  const [starting, setStarting] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadLatestJob = useCallback(async () => {
    const res = await fetch(`/api/research?leadId=${leadId}`);
    const data = await res.json();
    const jobs: WorkflowRunRow[] = data.jobs ?? [];
    setJob(jobs[0] ?? null);
  }, [leadId]);

  const loadReport = useCallback(async () => {
    const res = await fetch(`/api/research/company/${companyId}`);
    const data = await res.json();
    setReport(data.report ?? null);
  }, [companyId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    loadLatestJob();
    loadReport();
  }, [loadLatestJob, loadReport]);

  useEffect(() => {
    if (job && (job.status === "QUEUED" || job.status === "RUNNING")) {
      pollRef.current = setInterval(async () => {
        const res = await fetch(`/api/research/${job.id}`);
        const data = await res.json();
        const updated: WorkflowRunRow = data.job;
        setJob(updated);
        if (updated.status === "COMPLETED") {
          loadReport();
        }
      }, 1500);
      return () => {
        if (pollRef.current) clearInterval(pollRef.current);
      };
    }
  }, [job, loadReport]);

  async function start() {
    setStarting(true);
    const res = await fetch("/api/research", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leadId }),
    });
    const data = await res.json();
    setStarting(false);
    if (res.ok) setJob(data.job);
  }

  async function retry() {
    if (!job) return;
    setStarting(true);
    const res = await fetch(`/api/research/${job.id}/retry`, { method: "POST" });
    const data = await res.json();
    setStarting(false);
    if (res.ok) setJob(data.job);
  }

  if (job === undefined) {
    return (
      <div role="status" aria-label="Loading"><Skeleton className="h-24" /></div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-border bg-surface-raised p-4 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Research</h2>
          <p className="text-xs text-muted mt-0.5">
            {!job && "No research has been run for this company yet."}
            {job?.status === "QUEUED" && "Queued..."}
            {job?.status === "RUNNING" && (job.currentStage ?? "Running...")}
            {job?.status === "COMPLETED" &&
              `Last completed ${job.finishedAt ? new Date(job.finishedAt).toLocaleString() : ""}`}
            {job?.status === "FAILED" && `Failed: ${job.errorMessage}`}
          </p>
        </div>
        {(!job || job.status === "COMPLETED") && (
          <button
            onClick={start}
            disabled={starting}
            className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-3 py-1.5 disabled:opacity-60"
          >
            {starting ? "Starting..." : job ? "Re-run Research" : "Start Research"}
          </button>
        )}
        {job?.status === "FAILED" && (
          <button
            onClick={retry}
            disabled={starting}
            className="rounded-md border border-border-strong px-3 py-1.5 text-sm disabled:opacity-60"
          >
            {starting ? "Retrying..." : "Retry"}
          </button>
        )}
      </div>

      {job && (job.status === "QUEUED" || job.status === "RUNNING") && (
        <div className="rounded-lg border border-border bg-surface-raised p-4">
          <StageChecklist job={job} />
        </div>
      )}

      {job?.status === "FAILED" && (
        <div className="rounded-lg border border-danger/30 bg-danger/5 p-4 text-sm text-danger">
          {job.errorMessage}
        </div>
      )}

      {report && <ResearchReportView report={report} />}
    </div>
  );
}
