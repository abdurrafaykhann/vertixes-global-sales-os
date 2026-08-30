"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LEAD_STATUS_LABELS, LEAD_STATUS_ORDER } from "@/lib/lead-status";

interface PipelineLead {
  id: string;
  status: string;
  aiOpportunityScore: number | null;
  company: { name: string };
}

export function PipelineBoard() {
  const [leads, setLeads] = useState<PipelineLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragOverStatus, setDragOverStatus] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/leads?sortBy=aiOpportunityScore&sortDir=desc");
    const data = await res.json();
    setLeads(data.leads ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  async function moveLead(leadId: string, status: string) {
    setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, status } : l)));
    setMoving(leadId);
    await fetch(`/api/leads/${leadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    setMoving(null);
    load();
  }

  if (loading) return <div className="text-sm text-muted">Loading...</div>;

  return (
    <div className="flex gap-3 overflow-x-auto pb-4">
      {LEAD_STATUS_ORDER.map((status) => {
        const columnLeads = leads.filter((l) => l.status === status);
        return (
          <div
            key={status}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverStatus(status);
            }}
            onDragLeave={() => setDragOverStatus((s) => (s === status ? null : s))}
            onDrop={(e) => {
              e.preventDefault();
              const leadId = e.dataTransfer.getData("text/lead-id");
              setDragOverStatus(null);
              if (leadId) moveLead(leadId, status);
            }}
            className={`w-64 shrink-0 rounded-lg border p-2 flex flex-col gap-2 ${
              dragOverStatus === status ? "border-accent bg-accent/5" : "border-border"
            }`}
          >
            <div className="flex items-center justify-between px-1 py-1">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">
                {LEAD_STATUS_LABELS[status]}
              </span>
              <span className="text-xs text-muted">{columnLeads.length}</span>
            </div>
            <div className="flex flex-col gap-2 min-h-[40px]">
              {columnLeads.map((l) => (
                <div
                  key={l.id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/lead-id", l.id)}
                  className={`rounded-md border border-border bg-surface p-2.5 text-xs cursor-grab active:cursor-grabbing ${
                    moving === l.id ? "opacity-50" : ""
                  }`}
                >
                  <Link href={`/leads/${l.id}`} className="font-medium hover:text-accent block truncate">
                    {l.company.name}
                  </Link>
                  <div className="text-muted mt-1">
                    {l.aiOpportunityScore != null ? `AI opp. ${l.aiOpportunityScore}` : "Not scored"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
