"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface ConceptRow {
  id: string;
  status: "GENERATING" | "READY" | "FAILED";
  previewUrl: string;
  headline: string | null;
  subheadline: string | null;
  redesignPitch: string | null;
  errorMessage: string | null;
  createdAt: string;
}

const STATUS_LABELS: Record<string, string> = {
  GENERATING: "Generating...",
  READY: "Ready",
  FAILED: "Failed",
};

const STATUS_STYLES: Record<string, string> = {
  GENERATING: "bg-warning/10 text-warning",
  READY: "bg-success/10 text-success",
  FAILED: "bg-danger/10 text-danger",
};

export function WebsiteConceptPanel({ leadId }: { leadId: string }) {
  const [concepts, setConcepts] = useState<ConceptRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/website-concepts?leadId=${leadId}`);
    const data = await res.json();
    setConcepts(data.concepts ?? []);
  }, [leadId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  useEffect(() => {
    const generating = concepts?.some((c) => c.status === "GENERATING");
    if (generating && !pollRef.current) {
      pollRef.current = setInterval(load, 3000);
    } else if (!generating && pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [concepts, load]);

  async function generate() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/website-concepts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leadId }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not start website concept generation.");
      return;
    }
    load();
  }

  const latest = concepts?.[0];

  return (
    <div className="rounded-lg border border-border bg-surface-raised p-4">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-sm font-semibold tracking-tight">Website Concept</h2>
        {latest && (
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLES[latest.status]}`}>
            {STATUS_LABELS[latest.status]}
          </span>
        )}
      </div>
      <p className="text-xs text-muted mb-3">
        A redesign or new-site concept pitch grounded in this lead&apos;s research — never fabricated,
        never a generic template. Delivered as a private preview link.
      </p>

      {error && <p className="text-xs text-danger mb-2">{error}</p>}

      <button
        onClick={generate}
        disabled={busy || latest?.status === "GENERATING"}
        className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
      >
        {busy || latest?.status === "GENERATING"
          ? "Generating..."
          : latest
            ? "Regenerate Concept"
            : "Generate Concept"}
      </button>

      {latest?.status === "FAILED" && latest.errorMessage && (
        <p className="text-xs text-danger mt-2">{latest.errorMessage}</p>
      )}

      {latest?.status === "READY" && (
        <div className="rounded-md bg-surface p-3 text-sm mt-3">
          <div className="font-medium mb-1">{latest.headline}</div>
          <p className="text-muted mb-2">{latest.subheadline}</p>
          <a href={latest.previewUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline text-xs">
            {latest.previewUrl}
          </a>
        </div>
      )}

      {concepts && concepts.length > 1 && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-xs text-muted mb-1.5">Previous concepts</p>
          <ul className="flex flex-col gap-1">
            {concepts.slice(1).map((c) => (
              <li key={c.id} className="text-xs text-muted flex justify-between">
                <span>{new Date(c.createdAt).toLocaleDateString()}</span>
                <span className="flex items-center gap-2">
                  {STATUS_LABELS[c.status]}
                  {c.status === "READY" && (
                    <a href={c.previewUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                      View
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
