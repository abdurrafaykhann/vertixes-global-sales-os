"use client";

import { useState } from "react";

interface MatchRow {
  id: string;
  companyName: string;
  status: string;
}

interface ParsedResult {
  action: "research" | "qualify" | "delete" | "auto_pipeline" | "unsupported";
  explanation: string;
}

const ACTION_LABELS: Record<string, string> = {
  research: "Research",
  qualify: "Qualify",
  delete: "Delete",
  auto_pipeline: "Full pipeline (qualify → research → draft outreach)",
};

export function CommandCenterPanel() {
  const [instruction, setInstruction] = useState("");
  const [parsing, setParsing] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [result, setResult] = useState<ParsedResult | null>(null);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!instruction.trim()) return;
    setParsing(true);
    setError(null);
    setResult(null);
    setMatches([]);
    setOutcome(null);
    const res = await fetch("/api/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction }),
    });
    const data = await res.json();
    setParsing(false);
    if (!res.ok) {
      setError(data.error ?? "Could not parse that instruction.");
      return;
    }
    setResult(data.result);
    setMatches(data.matches ?? []);
  }

  async function confirmRun() {
    if (!result || result.action === "unsupported" || matches.length === 0) return;
    setExecuting(true);
    setError(null);
    const res = await fetch("/api/command/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: result.action, leadIds: matches.map((m) => m.id) }),
    });
    const data = await res.json();
    setExecuting(false);
    if (!res.ok) {
      setError(data.error ?? "Could not run this command.");
      return;
    }
    setOutcome(
      data.kind === "job"
        ? `Started on ${data.total} lead(s) — running in the background on the server, safe to navigate away. Track progress on the Jobs page.`
        : `Started on ${data.succeeded} of ${data.total} lead(s)${data.failed > 0 ? ` — ${data.failed} failed to start` : ""}.`,
    );
    setResult(null);
    setMatches([]);
    setInstruction("");
  }

  return (
    <div className="rounded-lg border border-border bg-surface-raised p-4">
      <h2 className="text-sm font-semibold tracking-tight mb-1">AI Command Center</h2>
      <p className="text-xs text-muted mb-3">
        Describe an action in plain language — it can trigger Research, Qualify, Delete, or the full
        qualify → research → draft-outreach pipeline on matching leads, and always asks you to confirm
        the exact list first. For a full chat experience with CSV upload, use the{" "}
        <a href="/assistant" className="text-accent hover:underline">
          AI Assistant
        </a>
        .
      </p>

      <div className="flex gap-2">
        <input
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder='e.g. "Research all opportunities in the fitness industry"'
          className="flex-1 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <button
          onClick={submit}
          disabled={parsing || !instruction.trim()}
          className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-3 py-1.5 disabled:opacity-60"
        >
          {parsing ? "Thinking..." : "Preview"}
        </button>
      </div>

      {error && <p className="text-xs text-danger mt-2">{error}</p>}
      {outcome && <p className="text-xs text-success mt-2">{outcome}</p>}

      {result && (
        <div className="mt-3 rounded-md bg-surface p-3 text-sm">
          <p>{result.explanation}</p>
          {result.action === "unsupported" ? (
            <p className="text-xs text-muted mt-2">This instruction isn&apos;t something the Command Center can run.</p>
          ) : (
            <>
              <p className="text-xs text-muted mt-2">
                {matches.length === 0
                  ? "No leads match this filter."
                  : `${matches.length} lead${matches.length === 1 ? "" : "s"} match${matches.length === 1 ? "es" : ""}:`}
              </p>
              {matches.length > 0 && (
                <ul className="mt-1 max-h-32 overflow-y-auto text-xs text-muted">
                  {matches.map((m) => (
                    <li key={m.id}>
                      {m.companyName} · {m.status}
                    </li>
                  ))}
                </ul>
              )}
              {matches.length > 0 && (
                <button
                  onClick={confirmRun}
                  disabled={executing}
                  className="mt-3 rounded-md bg-success text-success-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
                >
                  {executing
                    ? "Starting..."
                    : `Run ${ACTION_LABELS[result.action] ?? result.action} on ${matches.length} lead(s)`}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
