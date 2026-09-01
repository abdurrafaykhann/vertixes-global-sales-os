"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LEAD_STATUS_LABELS, LEAD_STATUS_ORDER, leadStatusLabel } from "@/lib/lead-status";
import { AddLeadDialog } from "./add-lead-dialog";
import type { LeadRow } from "./lead-type";

type SortBy = "createdAt" | "leadScore" | "aiOpportunityScore" | "websiteScore";

const SENIORITY_STYLES: Record<string, string> = {
  DECISION_MAKER: "bg-success/10 text-success",
  TEAM_MEMBER: "bg-accent/10 text-accent",
  UNKNOWN: "bg-border text-muted",
};
const SENIORITY_LABELS: Record<string, string> = {
  DECISION_MAKER: "Decision maker",
  TEAM_MEMBER: "Team member",
  UNKNOWN: "Unknown",
};

const WEBSITE_OPP_STYLES: Record<string, string> = {
  HIGH: "bg-danger/10 text-danger",
  MEDIUM: "bg-warning/10 text-warning",
  LOW: "bg-accent/10 text-accent",
  NONE: "bg-border text-muted",
};
const WEBSITE_OPP_LABELS: Record<string, string> = {
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
  NONE: "None",
};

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
  const [qualifying, setQualifying] = useState(false);
  const [minLeadScore, setMinLeadScore] = useState("");
  const [contactSeniority, setContactSeniority] = useState("");
  const [hasLinkedIn, setHasLinkedIn] = useState(false);
  const [websiteOpportunityTier, setWebsiteOpportunityTier] = useState("");
  const [industry, setIndustry] = useState("");
  const [industries, setIndustries] = useState<{ industry: string; count: number }[]>([]);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (status) params.set("status", status);
    if (campaignId) params.set("campaignId", campaignId);
    if (minLeadScore) params.set("minLeadScore", minLeadScore);
    if (contactSeniority) params.set("contactSeniority", contactSeniority);
    if (hasLinkedIn) params.set("hasLinkedIn", "true");
    if (websiteOpportunityTier) params.set("websiteOpportunityTier", websiteOpportunityTier);
    if (industry) params.set("industry", industry);
    params.set("sortBy", sortBy);
    params.set("sortDir", sortDir);

    const res = await fetch(`/api/leads?${params.toString()}`);
    const data = await res.json();
    setLeads(data.leads ?? []);
    setSelected(new Set());
    setLoading(false);
  }, [
    search,
    status,
    sortBy,
    sortDir,
    campaignId,
    minLeadScore,
    contactSeniority,
    hasLinkedIn,
    websiteOpportunityTier,
    industry,
  ]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount / filter change
    load();
  }, [load]);

  useEffect(() => {
    fetch("/api/leads/industries")
      .then((res) => res.json())
      .then((data) => setIndustries(data.industries ?? []));
  }, []);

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

  async function qualifySelected() {
    if (selected.size === 0) return;
    setQualifying(true);
    await Promise.all(
      Array.from(selected).map((leadId) =>
        fetch("/api/leads/qualify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leadId }),
        }),
      ),
    );
    setQualifying(false);
    load();
  }

  async function deleteSelected() {
    if (selected.size === 0) return;
    if (
      !window.confirm(
        `Delete ${selected.size} lead${selected.size === 1 ? "" : "s"}? This can't be undone.`,
      )
    ) {
      return;
    }
    setDeleting(true);
    await fetch("/api/leads/bulk-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leadIds: Array.from(selected) }),
    });
    setDeleting(false);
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
        <input
          type="number"
          min={0}
          max={100}
          value={minLeadScore}
          onChange={(e) => setMinLeadScore(e.target.value)}
          placeholder="Min lead score"
          className="w-32 rounded-md border border-border bg-surface px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <select
          value={contactSeniority}
          onChange={(e) => setContactSeniority(e.target.value)}
          className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
        >
          <option value="">Any contact seniority</option>
          <option value="DECISION_MAKER">Decision maker</option>
          <option value="TEAM_MEMBER">Team member</option>
          <option value="UNKNOWN">Unknown</option>
        </select>
        <label className="flex items-center gap-1.5 text-sm text-muted">
          <input
            type="checkbox"
            checked={hasLinkedIn}
            onChange={(e) => setHasLinkedIn(e.target.checked)}
          />
          Has LinkedIn
        </label>
        <select
          value={websiteOpportunityTier}
          onChange={(e) => setWebsiteOpportunityTier(e.target.value)}
          className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
          title="Deterministic flag — no website on file, or a low website audit score"
        >
          <option value="">Any website opportunity</option>
          <option value="HIGH">Website opp: High</option>
          <option value="MEDIUM">Website opp: Medium</option>
          <option value="LOW">Website opp: Low</option>
          <option value="NONE">Website opp: None</option>
        </select>
        <select
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
          className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
        >
          <option value="">All industries</option>
          {industries.map((i) => (
            <option key={i.industry} value={i.industry}>
              {i.industry} ({i.count})
            </option>
          ))}
        </select>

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
            <button
              onClick={qualifySelected}
              disabled={qualifying}
              className="rounded-md border border-border px-3 py-1.5 text-sm disabled:opacity-60"
              title="Fast AI qualification score — works even before Research has run"
            >
              {qualifying ? "Starting..." : "Qualify"}
            </button>
            <button
              onClick={deleteSelected}
              disabled={deleting}
              className="rounded-md border border-danger/40 text-danger px-3 py-1.5 text-sm disabled:opacity-60"
            >
              {deleting ? "Deleting..." : "Delete"}
            </button>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-border overflow-hidden overflow-x-auto">
        <table className="w-full text-sm min-w-[1100px]">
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
              <th className="text-left font-medium px-4 py-3">Website</th>
              <th className="text-left font-medium px-4 py-3">Industry</th>
              <th className="text-left font-medium px-4 py-3">Location</th>
              <th className="text-left font-medium px-4 py-3">Contact</th>
              <th className="text-left font-medium px-4 py-3">Role</th>
              <th className="text-left font-medium px-4 py-3">Seniority</th>
              <th className="text-left font-medium px-4 py-3">Email</th>
              <th className="text-left font-medium px-4 py-3">Phone</th>
              <th className="text-left font-medium px-4 py-3">LinkedIn</th>
              <th className="text-left font-medium px-4 py-3">Facebook</th>
              <th className="text-left font-medium px-4 py-3">Instagram</th>
              <th className="text-left font-medium px-4 py-3">Source</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
              <th className="text-left font-medium px-4 py-3">Lead score</th>
              <th className="text-left font-medium px-4 py-3">AI opp. score</th>
              <th className="text-left font-medium px-4 py-3">Website opp.</th>
            </tr>
          </thead>
          <tbody>
            {!loading && leads.length === 0 && (
              <tr>
                <td colSpan={18} className="px-4 py-10 text-center text-muted">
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
                <td className="px-4 py-3 text-xs">
                  {lead.company.website ? (
                    <a
                      href={lead.company.website}
                      target="_blank"
                      rel="noreferrer"
                      className="text-accent hover:underline"
                    >
                      {lead.company.domain ?? "Visit"}
                    </a>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-muted">{lead.company.industry ?? "—"}</td>
                <td className="px-4 py-3 text-muted">{lead.company.location ?? "—"}</td>
                <td className="px-4 py-3 text-muted">
                  {lead.company.contacts[0]?.name ?? "—"}
                </td>
                <td className="px-4 py-3 text-muted text-xs">
                  {lead.company.contacts[0]?.jobTitle ?? "—"}
                </td>
                <td className="px-4 py-3">
                  {lead.company.contacts[0] ? (
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${SENIORITY_STYLES[lead.company.contacts[0].seniority]}`}
                    >
                      {SENIORITY_LABELS[lead.company.contacts[0].seniority]}
                    </span>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-muted text-xs">
                  {lead.company.contacts[0]?.email ?? "—"}
                </td>
                <td className="px-4 py-3 text-muted text-xs">
                  {lead.company.contacts[0]?.phone ?? "—"}
                </td>
                <td className="px-4 py-3 text-xs">
                  {lead.company.contacts[0]?.linkedinUrl ? (
                    <a
                      href={lead.company.contacts[0].linkedinUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-accent hover:underline"
                    >
                      Profile
                    </a>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs">
                  {lead.company.contacts[0]?.facebookUrl ? (
                    <a
                      href={lead.company.contacts[0].facebookUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-accent hover:underline"
                    >
                      Page
                    </a>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs">
                  {lead.company.contacts[0]?.instagramUrl ? (
                    <a
                      href={lead.company.contacts[0].instagramUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-accent hover:underline"
                    >
                      Profile
                    </a>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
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
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${WEBSITE_OPP_STYLES[lead.websiteOpportunityTier]}`}
                  >
                    {WEBSITE_OPP_LABELS[lead.websiteOpportunityTier]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
