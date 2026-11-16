"use client";

import { useState } from "react";
import type { AgentRow } from "../agents/agent-type";

function toList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function CaseStudyForm({
  agents,
  onCreated,
}: {
  agents: AgentRow[];
  onCreated: () => void;
}) {
  const [title, setTitle] = useState("");
  const [clientName, setClientName] = useState("");
  const [industry, setIndustry] = useState("");
  const [problem, setProblem] = useState("");
  const [solution, setSolution] = useState("");
  const [results, setResults] = useState("");
  const [approvedClaims, setApprovedClaims] = useState("");
  const [agentIds, setAgentIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAgent(id: string) {
    setAgentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const res = await fetch("/api/case-studies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        clientName,
        industry,
        problem,
        solution,
        results,
        approvedClaims: toList(approvedClaims),
        technologies: [],
        mediaUrls: [],
        agentIds: Array.from(agentIds),
      }),
    });

    setSaving(false);

    if (!res.ok) {
      setError("Could not save case study. Check the required fields.");
      return;
    }

    setTitle("");
    setClientName("");
    setIndustry("");
    setProblem("");
    setSolution("");
    setResults("");
    setApprovedClaims("");
    setAgentIds(new Set());
    onCreated();
  }

  return (
    <form onSubmit={submit} className="rounded-lg border border-border bg-surface-raised p-5 flex flex-col gap-3">
      <h2 className="text-sm font-semibold tracking-tight">New case study</h2>
      <div className="grid grid-cols-3 gap-3">
        <input
          required
          placeholder="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <input
          required
          placeholder="Client name"
          value={clientName}
          onChange={(e) => setClientName(e.target.value)}
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <input
          required
          placeholder="Industry"
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
      </div>
      <textarea
        required
        placeholder="Problem"
        value={problem}
        onChange={(e) => setProblem(e.target.value)}
        rows={2}
        className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
      />
      <textarea
        required
        placeholder="Solution"
        value={solution}
        onChange={(e) => setSolution(e.target.value)}
        rows={2}
        className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
      />
      <textarea
        required
        placeholder="Results"
        value={results}
        onChange={(e) => setResults(e.target.value)}
        rows={2}
        className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
      />
      <input
        placeholder="Approved claims the AI may cite verbatim (comma-separated)"
        value={approvedClaims}
        onChange={(e) => setApprovedClaims(e.target.value)}
        className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
      />

      {agents.length > 0 && (
        <div>
          <div className="text-xs text-muted mb-1.5">Related agents</div>
          <div className="flex flex-wrap gap-2">
            {agents.map((a) => (
              <button
                type="button"
                key={a.id}
                onClick={() => toggleAgent(a.id)}
                className={`text-xs rounded-full px-2.5 py-1 border ${
                  agentIds.has(a.id)
                    ? "border-accent bg-accent/10 text-accent"
                    : "border-border-strong text-muted"
                }`}
              >
                {a.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && <p className="text-xs text-danger">{error}</p>}

      <button
        type="submit"
        disabled={saving}
        className="self-start rounded-md bg-accent text-accent-foreground text-sm font-medium px-4 py-2 disabled:opacity-60"
      >
        {saving ? "Saving..." : "Add case study"}
      </button>
    </form>
  );
}
