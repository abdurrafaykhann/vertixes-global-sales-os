"use client";

import { useCallback, useEffect, useState } from "react";
import { AgentFormDialog } from "./agent-form-dialog";
import type { AgentRow } from "./agent-type";

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: "bg-success/10 text-success",
  DRAFT: "bg-warning/10 text-warning",
  ARCHIVED: "bg-surface text-muted",
};

function formatPrice(cents: number | null) {
  if (cents === null) return "—";
  return `$${cents.toLocaleString()}`;
}

export function AgentInventoryView() {
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [dialogAgent, setDialogAgent] = useState<AgentRow | "new" | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/agents");
    const data = await res.json();
    setAgents(data.agents ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  async function archiveToggle(agent: AgentRow) {
    const nextStatus = agent.status === "ARCHIVED" ? "DRAFT" : "ARCHIVED";
    await fetch(`/api/agents/${agent.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    load();
  }

  async function duplicate(agent: AgentRow) {
    await fetch(`/api/agents/${agent.id}/duplicate`, { method: "POST" });
    load();
  }

  return (
    <div className="flex flex-col gap-6 p-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Agent Inventory</h1>
          <p className="text-sm text-muted mt-1">
            {agents.length} agent{agents.length === 1 ? "" : "s"} — the AI products Vertixes Global
            sells.
          </p>
        </div>
        <button
          onClick={() => setDialogAgent("new")}
          className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-3 py-1.5"
        >
          Add Agent
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {agents.length === 0 && (
          <div className="col-span-full rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
            No agents yet. Add your first inventory entry.
          </div>
        )}
        {agents.map((agent) => (
          <div key={agent.id} className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="font-medium">{agent.name}</h2>
                <p className="text-xs text-muted mt-0.5">{agent.category}</p>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLES[agent.status]}`}
              >
                {agent.status}
              </span>
            </div>

            <p className="text-sm text-muted line-clamp-3">{agent.description}</p>

            {agent.capabilities.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {agent.capabilities.slice(0, 4).map((c) => (
                  <span key={c} className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-muted">
                    {c}
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between text-sm">
              <span>
                Setup <span className="font-medium">{formatPrice(agent.setupPrice)}</span>
              </span>
              <span>
                Monthly <span className="font-medium">{formatPrice(agent.monthlyPrice)}</span>
              </span>
            </div>

            {agent.caseStudies.length > 0 && (
              <p className="text-xs text-muted">
                Case studies: {agent.caseStudies.map((cs) => cs.caseStudy.clientName).join(", ")}
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1 border-t border-border mt-1">
              <button
                onClick={() => setDialogAgent(agent)}
                className="text-xs rounded-md border border-border-strong px-2 py-1 text-muted hover:text-foreground"
              >
                Edit
              </button>
              <button
                onClick={() => duplicate(agent)}
                className="text-xs rounded-md border border-border-strong px-2 py-1 text-muted hover:text-foreground"
              >
                Duplicate
              </button>
              <button
                onClick={() => archiveToggle(agent)}
                className="text-xs rounded-md border border-border-strong px-2 py-1 text-muted hover:text-foreground"
              >
                {agent.status === "ARCHIVED" ? "Unarchive" : "Archive"}
              </button>
              {agent.demoUrl ? (
                <a
                  href={agent.demoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs rounded-md border border-border-strong px-2 py-1 text-muted hover:text-foreground"
                >
                  View Demo
                </a>
              ) : (
                <span className="text-xs rounded-md border border-border px-2 py-1 text-muted/50">
                  No demo
                </span>
              )}
              {agent.n8nWorkflowId ? (
                <span
                  className="text-xs rounded-md border border-border px-2 py-1 text-muted"
                  title={`n8n workflow: ${agent.n8nWorkflowId} — live monitoring arrives in Phase 9`}
                >
                  Workflow: {agent.n8nWorkflowId}
                </span>
              ) : (
                <span className="text-xs rounded-md border border-border px-2 py-1 text-muted/50">
                  No workflow
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      {dialogAgent && (
        <AgentFormDialog
          agent={dialogAgent === "new" ? undefined : dialogAgent}
          onClose={() => setDialogAgent(null)}
          onSaved={() => {
            setDialogAgent(null);
            load();
          }}
        />
      )}
    </div>
  );
}
