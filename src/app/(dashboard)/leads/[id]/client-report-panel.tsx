"use client";

import { useCallback, useEffect, useState } from "react";
import { ClientReportContentView } from "@/components/client-report/client-report-content-view";
import type { ClientReportContent } from "@/lib/validation/reports";
import { Skeleton } from "@/components/ui/skeleton";

interface ClientReportVersionRow {
  id: string;
  versionNumber: number;
  content: ClientReportContent;
  changeNote: string;
  createdAt: string;
}

interface ClientReportRow {
  id: string;
  status: "GENERATING" | "PENDING_APPROVAL" | "APPROVED" | "PUBLISHED" | "ARCHIVED";
  publicToken: string | null;
  ctaUrl: string | null;
  publishedVersionId: string | null;
  versions: ClientReportVersionRow[];
}

const STATUS_LABELS: Record<string, string> = {
  GENERATING: "Generating...",
  PENDING_APPROVAL: "Pending approval",
  APPROVED: "Approved — not yet published",
  PUBLISHED: "Published",
  ARCHIVED: "Revoked / archived",
};

const STATUS_STYLES: Record<string, string> = {
  GENERATING: "bg-warning/10 text-warning",
  PENDING_APPROVAL: "bg-warning/10 text-warning",
  APPROVED: "bg-accent/10 text-accent",
  PUBLISHED: "bg-success/10 text-success",
  ARCHIVED: "bg-surface text-muted",
};

export function ClientReportPanel({ companyId }: { companyId: string }) {
  const [clientReport, setClientReport] = useState<ClientReportRow | null | undefined>(undefined);
  const [analytics, setAnalytics] = useState<{
    viewCount: number;
    ctaClickCount: number;
    lastViewedAt: string | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editValues, setEditValues] = useState<Partial<ClientReportContent>>({});
  const [copyNotice, setCopyNotice] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/client-reports/company/${companyId}`);
    const data = await res.json();
    setClientReport(data.clientReport ?? null);
    setAnalytics(data.analytics ?? null);
  }, [companyId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  const latestVersion = clientReport?.versions[0] ?? null;

  async function generate() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/client-reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companyId }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not generate client report.");
      return;
    }
    load();
  }

  async function regenerate() {
    if (!clientReport) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/client-reports/${clientReport.id}/regenerate`, { method: "POST" });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not regenerate report.");
      return;
    }
    load();
  }

  async function approve() {
    if (!clientReport) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/client-reports/${clientReport.id}/approve`, { method: "POST" });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not approve.");
      return;
    }
    load();
  }

  async function publish() {
    if (!clientReport) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/client-reports/${clientReport.id}/publish`, { method: "POST" });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not publish.");
      return;
    }
    load();
  }

  async function revoke() {
    if (!clientReport) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/client-reports/${clientReport.id}/revoke`, { method: "POST" });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not revoke.");
      return;
    }
    load();
  }

  async function saveEdit() {
    if (!clientReport) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/client-reports/${clientReport.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editValues),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not save edit.");
      return;
    }
    setEditing(false);
    load();
  }

  function startEdit() {
    if (!latestVersion) return;
    setEditValues({
      executiveOverview: latestVersion.content.executiveOverview,
      nextStepMessage: latestVersion.content.nextStepMessage,
      ctaLabel: latestVersion.content.ctaLabel,
    });
    setEditing(true);
  }

  function copyLink() {
    if (!clientReport?.publicToken) return;
    const url = `${window.location.origin}/report/${clientReport.publicToken}`;
    navigator.clipboard.writeText(url);
    setCopyNotice(true);
    setTimeout(() => setCopyNotice(false), 2000);
  }

  if (clientReport === undefined) {
    return <div role="status" aria-label="Loading"><Skeleton className="h-24" /></div>;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-sm font-semibold tracking-tight">Client Opportunity Report</h2>
          {clientReport && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLES[clientReport.status]}`}
            >
              {STATUS_LABELS[clientReport.status]}
            </span>
          )}
        </div>
        <p className="text-xs text-muted mb-3">
          A polished, branded sales asset derived from the internal research — never exposes
          confidence scores, sales strategy, or internal notes.
        </p>

        {error && <p className="text-xs text-danger mb-2">{error}</p>}

        <div className="flex flex-wrap gap-2">
          {!clientReport && (
            <button
              onClick={generate}
              disabled={busy}
              className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
            >
              {busy ? "Generating..." : "Generate Client Report"}
            </button>
          )}

          {clientReport && (
            <>
              <button
                onClick={() => setShowPreview((v) => !v)}
                className="rounded-md border border-border-strong px-3 py-1.5 text-xs"
              >
                {showPreview ? "Hide Preview" : "Preview Client Report"}
              </button>

              {clientReport.status !== "PUBLISHED" && (
                <button
                  onClick={startEdit}
                  disabled={busy}
                  className="rounded-md border border-border-strong px-3 py-1.5 text-xs disabled:opacity-60"
                >
                  Edit Client Report
                </button>
              )}

              <button
                onClick={regenerate}
                disabled={busy}
                className="rounded-md border border-border-strong px-3 py-1.5 text-xs disabled:opacity-60"
              >
                {busy ? "Working..." : "Regenerate"}
              </button>

              {clientReport.status === "PENDING_APPROVAL" && (
                <button
                  onClick={approve}
                  disabled={busy}
                  className="rounded-md bg-success text-success-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
                >
                  Approve
                </button>
              )}

              {clientReport.status === "APPROVED" && (
                <button
                  onClick={publish}
                  disabled={busy}
                  className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
                >
                  Publish
                </button>
              )}

              {clientReport.status === "PUBLISHED" && (
                <>
                  <button
                    onClick={copyLink}
                    className="rounded-md border border-border-strong px-3 py-1.5 text-xs"
                  >
                    {copyNotice ? "Copied!" : "Copy Private Link"}
                  </button>
                  <a
                    href={`/report/${clientReport.publicToken}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-md border border-border-strong px-3 py-1.5 text-xs"
                  >
                    Open Public Report
                  </a>
                  <button
                    onClick={revoke}
                    disabled={busy}
                    className="rounded-md border border-danger/40 text-danger px-3 py-1.5 text-xs disabled:opacity-60"
                  >
                    Revoke
                  </button>
                </>
              )}

              {clientReport.status === "ARCHIVED" && (
                <button
                  onClick={publish}
                  disabled={busy}
                  className="rounded-md border border-border-strong px-3 py-1.5 text-xs disabled:opacity-60"
                  title="Re-publish the last approved version"
                >
                  Re-publish
                </button>
              )}
            </>
          )}
        </div>

        {clientReport?.status === "PUBLISHED" && analytics && (
          <div className="mt-3 pt-3 border-t border-border flex gap-6 text-xs text-muted">
            <span>Report views: {analytics.viewCount}</span>
            <span>CTA clicks: {analytics.ctaClickCount}</span>
            <span>
              Last viewed:{" "}
              {analytics.lastViewedAt ? new Date(analytics.lastViewedAt).toLocaleString() : "never"}
            </span>
          </div>
        )}

        {clientReport && clientReport.versions.length > 0 && (
          <div className="mt-3 pt-3 border-t border-border">
            <p className="text-xs text-muted mb-1.5">Versions</p>
            <ul className="flex flex-col gap-1">
              {clientReport.versions.map((v) => (
                <li key={v.id} className="text-xs text-muted flex justify-between">
                  <span>
                    Version {v.versionNumber} — {v.changeNote}
                    {v.id === clientReport.publishedVersionId && (
                      <span className="ml-2 text-success font-medium">Published</span>
                    )}
                  </span>
                  <span>{new Date(v.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {editing && (
        <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
          <h3 className="text-sm font-semibold tracking-tight">Edit key sections</h3>
          <label className="text-xs text-muted flex flex-col gap-1">
            Executive Overview
            <textarea
              value={editValues.executiveOverview ?? ""}
              onChange={(e) => setEditValues((v) => ({ ...v, executiveOverview: e.target.value }))}
              rows={4}
              className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          <label className="text-xs text-muted flex flex-col gap-1">
            Next Step Message
            <textarea
              value={editValues.nextStepMessage ?? ""}
              onChange={(e) => setEditValues((v) => ({ ...v, nextStepMessage: e.target.value }))}
              rows={2}
              className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          <label className="text-xs text-muted flex flex-col gap-1">
            CTA Button Label
            <input
              value={editValues.ctaLabel ?? ""}
              onChange={(e) => setEditValues((v) => ({ ...v, ctaLabel: e.target.value }))}
              className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => setEditing(false)}
              className="rounded-md border border-border-strong px-3 py-1.5 text-xs text-muted"
            >
              Cancel
            </button>
            <button
              onClick={saveEdit}
              disabled={busy}
              className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
            >
              {busy ? "Saving..." : "Save as new version"}
            </button>
          </div>
        </div>
      )}

      {showPreview && latestVersion && (
        <div className="rounded-lg border border-border p-6 bg-surface/40">
          <p className="text-xs text-muted mb-4 uppercase tracking-wider">
            Preview — Version {latestVersion.versionNumber}
          </p>
          <ClientReportContentView
            content={latestVersion.content}
            ctaUrl={clientReport?.ctaUrl ?? null}
            ctaHref="#"
          />
        </div>
      )}
    </div>
  );
}
