"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LEAD_STATUS_LABELS, LEAD_STATUS_ORDER, leadStatusLabel } from "@/lib/lead-status";
import { AddLeadDialog } from "./add-lead-dialog";
import type { LeadRow } from "./lead-type";

type SortBy = "createdAt" | "leadScore" | "aiOpportunityScore" | "websiteScore";

export function LeadsTable() {
  const searchParams = useSearchParams();
  const campaignId = searchParams.get("campaignId") ?? undefined;

  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sortBy, setSortBy] = useState<SortBy>("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState("");
  const [researching, setResearching] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (status) params.set("status", status);
    if (campaignId) params.set("campaignId", campaignId);
    params.set("sortBy", sortBy);
    params.set("sortDir", sortDir);

    const res = await fetch(`/api/leads?${params.toString()}`);
    const data = await res.json();
    setLeads(data.leads ?? []);
    setSelected(new Set());
    setLoading(false);
  }, [search, status, sortBy, sortDir, campaignId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount / filter change
    load();
  }, [load]);

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => (prev.size === leads.length ? new Set() : new Set(leads.map((l) => l.id))));
  }

  async function applyBulkStatus() {
    if (!bulkStatus || selected.size === 0) return;
    await fetch("/api/leads/bulk-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leadIds: Array.from(selected), status: bulkStatus }),
    });
    setBulkStatus("");
    load();
  }

  async function researchSelected() {
    if (selected.size === 0) return;
    setResearching(true);
    await Promise.all(
      Array.from(selected).map((leadId) =>
        fetch("/api/research", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leadId }),
        }),
      ),
    );
    setResearching(false);
    load();
  }

  return (
    <div className="flex flex-col gap-4 p-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Leads</h1>
          <p className="text-sm text-muted mt-1">
            {leads.length} lead{leads.length === 1 ? "" : "s"}
            {campaignId && (
              <>
                {" "}
                · filtered by campaign ·{" "}
                <Link href="/leads" className="text-accent hover:underline">
                  clear
                </Link>
              </>
            )}
          </p>
        </div>
        <div className="relative flex items-center gap-2">
          <Link
            href="/campaigns"
            className="rounded-md border border-border px-3 py-1.5 text-sm text-muted hover:text-foreground"
          >
            Find Leads
          </Link>
          <Link
            href="/leads/import"
            className="rounded-md border border-border px-3 py-1.5 text-sm text-muted hover:text-foreground"
          >
            Upload CSV
          </Link>
          <AddLeadDialog onCreated={load} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search company, industry, location..."
          className="w-72 rounded-md border border-border bg-surface px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
        >
          <option value="">All statuses</option>
          {LEAD_STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {LEAD_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortBy)}
          className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
        >
          <option value="createdAt">Sort: Newest</option>
          <option value="leadScore">Sort: Lead score</option>
          <option value="aiOpportunityScore">Sort: AI opportunity score</option>
          <option value="websiteScore">Sort: Website score</option>
        </select>
        <button
          onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
          className="rounded-md border border-border px-2.5 py-1.5 text-sm text-muted"
        >
          {sortDir === "asc" ? "Asc" : "Desc"}
        </button>

        {selected.size > 0 && (
          <div className="flex items-center gap-2 ml-auto">
            <span className="text-sm text-muted">{selected.size} selected</span>
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value)}
              className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
            >
              <option value="">Move to...</option>
              {LEAD_STATUS_ORDER.map((s) => (
                <option key={s} value={s}>
                  {LEAD_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <button
              onClick={applyBulkStatus}
              disabled={!bulkStatus}
              className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-3 py-1.5 disabled:opacity-60"
            >
              Apply
            </button>
            <button
              onClick={researchSelected}
              disabled={researching}
              className="rounded-md border border-border px-3 py-1.5 text-sm disabled:opacity-60"
            >
              {researching ? "Starting..." : "Research"}
            </button>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-border overflow-hidden overflow-x-auto">
        <table className="w-full text-sm min-w-[900px]">
          <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
            <tr>
              <th className="px-4 py-3 w-8">
                <input
                  type="checkbox"
                  checked={leads.length > 0 && selected.size === leads.length}
                  onChange={toggleAll}
                />
              </th>
              <th className="text-left font-medium px-4 py-3">Company</th>
              <th className="text-left font-medium px-4 py-3">Industry</th>
              <th className="text-left font-medium px-4 py-3">Location</th>
              <th className="text-left font-medium px-4 py-3">Contact</th>
              <th className="text-left font-medium px-4 py-3">Source</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
              <th className="text-left font-medium px-4 py-3">Lead score</th>
              <th className="text-left font-medium px-4 py-3">AI opp. score</th>
            </tr>
          </thead>
          <tbody>
            {!loading && leads.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-muted">
                  No leads yet. Add one manually, or create a campaign.
                </td>
              </tr>
            )}
            {leads.map((lead) => (
              <tr key={lead.id} className="border-t border-border hover:bg-surface/60">
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selected.has(lead.id)}
                    onChange={() => toggleSelected(lead.id)}
                  />
                </td>
                <td className="px-4 py-3">
                  <Link href={`/leads/${lead.id}`} className="font-medium hover:text-accent">
                    {lead.company.name}
                  </Link>
                  {lead.company.isDemo && (
                    <span className="ml-2 rounded-full bg-warning/10 text-warning text-[10px] px-1.5 py-0.5">
                      DEMO
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-muted">{lead.company.industry ?? "—"}</td>
                <td className="px-4 py-3 text-muted">{lead.company.location ?? "—"}</td>
                <td className="px-4 py-3 text-muted">
                  {lead.company.contacts[0]?.name ?? "—"}
                </td>
                <td className="px-4 py-3 text-muted text-xs">
                  {lead.sourceType === "CSV" ? "CSV" : lead.sourceType === "N8N" ? "Discovery" : "Manual"}
                </td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-surface px-2.5 py-1 text-xs">
                    {leadStatusLabel(lead.status)}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted">{lead.leadScore ?? "—"}</td>
                <td className="px-4 py-3 text-muted">{lead.aiOpportunityScore ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
