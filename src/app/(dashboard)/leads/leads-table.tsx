"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronsUpDown, SearchX, SlidersHorizontal, TriangleAlert, Upload, Users } from "lucide-react";
import { LEAD_STATUS_LABELS, LEAD_STATUS_ORDER, leadStatusLabel, leadStatusTone } from "@/lib/lead-status";
import { cn } from "@/lib/cn";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { AddLeadDialog } from "./add-lead-dialog";
import { SavedViewsBar, type ViewQuery } from "./saved-views-bar";
import type { LeadRow } from "./lead-type";

type SortBy = "createdAt" | "leadScore" | "aiOpportunityScore" | "websiteScore";

const SENIORITY_TONE: Record<string, BadgeTone> = {
  DECISION_MAKER: "success",
  TEAM_MEMBER: "info",
  UNKNOWN: "neutral",
};
const SENIORITY_LABELS: Record<string, string> = {
  DECISION_MAKER: "Decision maker",
  TEAM_MEMBER: "Team member",
  UNKNOWN: "Unknown",
};

// A poor website is a *sales opportunity*, so a high tier is the interesting one — not an alarm.
const WEBSITE_OPP_TONE: Record<string, BadgeTone> = { HIGH: "accent", MEDIUM: "info", LOW: "neutral", NONE: "neutral" };
const WEBSITE_OPP_LABELS: Record<string, string> = { HIGH: "High", MEDIUM: "Medium", LOW: "Low", NONE: "None" };

const SOURCE_LABEL: Record<LeadRow["sourceType"], string> = { CSV: "CSV import", N8N: "Discovery", MANUAL: "Manual" };

function ScoreCell({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted">—</span>;
  return (
    <div className="flex items-center gap-2">
      <span className="w-7 text-right text-[13px] font-medium tabular-nums">{value}</span>
      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-surface" aria-hidden>
        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}

function SocialLinks({ contact }: { contact: LeadRow["company"]["contacts"][number] | undefined }) {
  const links = [
    { href: contact?.linkedinUrl, label: "LinkedIn", short: "in" },
    { href: contact?.facebookUrl, label: "Facebook", short: "fb" },
    { href: contact?.instagramUrl, label: "Instagram", short: "ig" },
  ].filter((l): l is { href: string; label: string; short: string } => Boolean(l.href));

  if (links.length === 0) return null;
  return (
    <div className="mt-1 flex gap-1">
      {links.map((l) => (
        <a
          key={l.label}
          href={l.href}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={`${l.label} profile (opens in a new tab)`}
          title={l.label}
          className="rounded border border-border-strong px-1.5 py-0.5 font-mono text-[11px] text-muted hover:border-accent hover:text-accent"
        >
          {l.short}
        </a>
      ))}
    </div>
  );
}

function SortHeader({
  label,
  column,
  sortBy,
  sortDir,
  onSort,
  className,
}: {
  label: string;
  column: SortBy;
  sortBy: SortBy;
  sortDir: "asc" | "desc";
  onSort: (c: SortBy) => void;
  className?: string;
}) {
  const active = sortBy === column;
  const Icon = !active ? ChevronsUpDown : sortDir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
      className={cn("px-3 py-2.5 text-left font-medium", className)}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={cn("inline-flex items-center gap-1 uppercase tracking-[0.06em] hover:text-foreground", active && "text-foreground")}
      >
        {label}
        <Icon className="h-3 w-3" aria-hidden />
      </button>
    </th>
  );
}

const HEAD = "px-3 py-2.5 text-left font-medium uppercase tracking-[0.06em]";

export function LeadsTable() {
  const searchParams = useSearchParams();
  const campaignId = searchParams.get("campaignId") ?? undefined;

  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sortBy, setSortBy] = useState<SortBy>("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState("");
  const [researching, setResearching] = useState(false);
  const [qualifying, setQualifying] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichNote, setEnrichNote] = useState<string | null>(null);
  const [minLeadScore, setMinLeadScore] = useState("");
  const [contactSeniority, setContactSeniority] = useState("");
  const [hasLinkedIn, setHasLinkedIn] = useState(false);
  const [websiteOpportunityTier, setWebsiteOpportunityTier] = useState("");
  const [industry, setIndustry] = useState("");
  const [industries, setIndustries] = useState<{ industry: string; count: number }[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [ownerId, setOwnerId] = useState("");
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [bulkOwner, setBulkOwner] = useState("");

  const PAGE_SIZE = 50;

  const buildQuery = useCallback(() => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (status) params.set("status", status);
    if (campaignId) params.set("campaignId", campaignId);
    if (minLeadScore) params.set("minLeadScore", minLeadScore);
    if (contactSeniority) params.set("contactSeniority", contactSeniority);
    if (hasLinkedIn) params.set("hasLinkedIn", "true");
    if (websiteOpportunityTier) params.set("websiteOpportunityTier", websiteOpportunityTier);
    if (industry) params.set("industry", industry);
    if (ownerId) params.set("ownerId", ownerId);
    params.set("sortBy", sortBy);
    params.set("sortDir", sortDir);
    params.set("limit", String(PAGE_SIZE));
    return params;
  }, [search, status, sortBy, sortDir, campaignId, minLeadScore, contactSeniority, hasLinkedIn, websiteOpportunityTier, industry, ownerId]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const res = await fetch(`/api/leads?${buildQuery().toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setLeads(data.leads ?? []);
      setNextCursor(data.nextCursor ?? null);
      setTotal(typeof data.total === "number" ? data.total : null);
      setSelected(new Set());
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const params = buildQuery();
      params.set("cursor", nextCursor);
      const res = await fetch(`/api/leads?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      // The cursor makes pages stable, but never show a lead twice if one slips in.
      setLeads((prev) => {
        const seen = new Set(prev.map((l) => l.id));
        return [...prev, ...(data.leads ?? []).filter((l: LeadRow) => !seen.has(l.id))];
      });
      setNextCursor(data.nextCursor ?? null);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount / filter change
    load();
  }, [load]);

  useEffect(() => {
    fetch("/api/users")
      .then((res) => res.json())
      .then((data) => setUsers(data.users ?? []))
      .catch(() => setUsers([]));
  }, []);

  useEffect(() => {
    fetch("/api/leads/industries")
      .then((res) => res.json())
      .then((data) => setIndustries(data.industries ?? []))
      .catch(() => setIndustries([]));
  }, []);

  function handleSort(column: SortBy) {
    if (column === sortBy) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(column);
      setSortDir("desc");
    }
  }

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

  async function enrichSelected() {
    if (selected.size === 0) return;
    setEnriching(true);
    setEnrichNote(null);
    try {
      const res = await fetch("/api/leads/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadIds: Array.from(selected) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) setEnrichNote("Could not start enrichment. Try again.");
      else if (data?.kind === "sync") setEnrichNote(data.result.message);
      else setEnrichNote(`Enriching ${data.total} leads in the background. Progress is on the Jobs page.`);
    } catch {
      setEnrichNote("Could not start enrichment. Check your connection and try again.");
    }
    setEnriching(false);
    load();
  }

  async function assignSelected() {
    if (selected.size === 0 || !bulkOwner) return;
    await fetch("/api/leads/bulk-owner", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leadIds: Array.from(selected), ownerId: bulkOwner === "none" ? null : bulkOwner }),
    });
    setBulkOwner("");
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

  const advancedCount = [minLeadScore, contactSeniority, hasLinkedIn ? "x" : "", websiteOpportunityTier].filter(Boolean).length;
  const filtersActive = Boolean(search || status || industry || ownerId) || advancedCount > 0;

  const currentQuery: ViewQuery = {
    search: search || undefined,
    status: status || undefined,
    industry: industry || undefined,
    minLeadScore: minLeadScore ? Number(minLeadScore) : undefined,
    contactSeniority: (contactSeniority || undefined) as ViewQuery["contactSeniority"],
    hasLinkedIn: hasLinkedIn || undefined,
    websiteOpportunityTier: (websiteOpportunityTier || undefined) as ViewQuery["websiteOpportunityTier"],
    ownerId: ownerId || undefined,
    sortBy,
    sortDir,
  };

  function applyView(q: ViewQuery) {
    setSearch(q.search ?? "");
    setStatus(q.status ?? "");
    setIndustry(q.industry ?? "");
    setMinLeadScore(q.minLeadScore != null ? String(q.minLeadScore) : "");
    setContactSeniority(q.contactSeniority ?? "");
    setHasLinkedIn(Boolean(q.hasLinkedIn));
    setWebsiteOpportunityTier(q.websiteOpportunityTier ?? "");
    setOwnerId(q.ownerId ?? "");
    setSortBy(q.sortBy ?? "createdAt");
    setSortDir(q.sortDir ?? "desc");
  }

  function clearFilters() {
    setSearch("");
    setStatus("");
    setIndustry("");
    setMinLeadScore("");
    setContactSeniority("");
    setHasLinkedIn(false);
    setWebsiteOpportunityTier("");
    setOwnerId("");
  }

  const allSelected = leads.length > 0 && selected.size === leads.length;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Leads"
        description={
          <>
            {loading && leads.length === 0 ? "Loading…" : `${(total ?? leads.length).toLocaleString()} lead${(total ?? leads.length) === 1 ? "" : "s"}${nextCursor ? ` · showing ${leads.length.toLocaleString()}` : ""}`}
            {campaignId && (
              <>
                {" · filtered by campaign · "}
                <Link href="/leads" className="text-accent hover:underline">
                  clear
                </Link>
              </>
            )}
          </>
        }
        actions={
          <div className="relative flex flex-wrap items-center gap-2">
            <Link href="/campaigns" className={buttonClasses("secondary")}>
              Find leads
            </Link>
            <Link href="/leads/duplicates" className={buttonClasses("secondary")}>
              Duplicates
            </Link>
            <Link href="/leads/import" className={buttonClasses("secondary")}>
              <Upload className="h-4 w-4" aria-hidden />
              Upload CSV
            </Link>
            <AddLeadDialog onCreated={load} />
          </div>
        }
      />

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="search"
            aria-label="Search leads"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, industry, location…"
            className="w-full sm:w-72"
          />
          <Select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="min-w-0 flex-1 sm:flex-none"
          >
            <option value="">All statuses</option>
            {LEAD_STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {LEAD_STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter by industry"
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            className="min-w-0 flex-1 sm:flex-none"
          >
            <option value="">All industries</option>
            {industries.map((i) => (
              <option key={i.industry} value={i.industry}>
                {i.industry} ({i.count})
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="min-w-0 flex-1 sm:flex-none">
            <option value="">Any owner</option>
            <option value="none">Unassigned</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
          <Button aria-expanded={moreOpen} aria-controls="more-filters" onClick={() => setMoreOpen((o) => !o)}>
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            More filters
            {advancedCount > 0 && <Badge tone="accent">{advancedCount}</Badge>}
          </Button>
          {filtersActive && (
            <Button variant="ghost" onClick={clearFilters}>
              Clear
            </Button>
          )}
        </div>

        <SavedViewsBar current={currentQuery} onApply={applyView} />

        {moreOpen && (
          <div
            id="more-filters"
            className="flex flex-wrap items-end gap-4 rounded-lg border border-border bg-surface-raised p-4"
          >
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">Minimum lead score</span>
              <Input
                type="number"
                min={0}
                max={100}
                value={minLeadScore}
                onChange={(e) => setMinLeadScore(e.target.value)}
                placeholder="0–100"
                className="w-32"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">Contact seniority</span>
              <Select value={contactSeniority} onChange={(e) => setContactSeniority(e.target.value)}>
                <option value="">Any</option>
                <option value="DECISION_MAKER">Decision maker</option>
                <option value="TEAM_MEMBER">Team member</option>
                <option value="UNKNOWN">Unknown</option>
              </Select>
            </label>
            <label
              className="flex flex-col gap-1"
              title="Deterministic flag — no website on file, or a low website audit score"
            >
              <span className="text-xs font-medium text-muted">Website opportunity</span>
              <Select value={websiteOpportunityTier} onChange={(e) => setWebsiteOpportunityTier(e.target.value)}>
                <option value="">Any</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
                <option value="NONE">None</option>
              </Select>
            </label>
            <label className="flex h-9 items-center gap-2 text-sm">
              <input type="checkbox" checked={hasLinkedIn} onChange={(e) => setHasLinkedIn(e.target.checked)} />
              Has LinkedIn
            </label>
          </div>
        )}

        {enrichNote && (
          <p role="status" className="rounded-lg border border-border bg-surface-raised px-3 py-2 text-sm text-muted">
            {enrichNote}
          </p>
        )}

        {selected.size > 0 && (
          <div
            role="region"
            aria-label="Bulk actions"
            className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/40 bg-accent/8 px-3 py-2.5"
          >
            <span className="mr-1 text-sm font-medium tabular-nums">{selected.size} selected</span>
            <Select aria-label="Move selected leads to status" value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value)}>
              <option value="">Move to…</option>
              {LEAD_STATUS_ORDER.map((s) => (
                <option key={s} value={s}>
                  {LEAD_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
            <Button variant="primary" onClick={applyBulkStatus} disabled={!bulkStatus}>
              Apply
            </Button>
            <Button onClick={researchSelected} disabled={researching}>
              {researching ? "Starting…" : "Research"}
            </Button>
            <Button
              onClick={qualifySelected}
              disabled={qualifying}
              title="Fast AI qualification score — works even before Research has run"
            >
              {qualifying ? "Starting…" : "Qualify"}
            </Button>
            <Button
              onClick={enrichSelected}
              disabled={enriching}
              title="Look for real emails, phone numbers and social links on each company’s own website"
            >
              {enriching ? "Enriching…" : "Enrich"}
            </Button>
            <Select aria-label="Assign selected leads to" value={bulkOwner} onChange={(e) => setBulkOwner(e.target.value)}>
              <option value="">Assign to…</option>
              <option value="none">Unassigned</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
            <Button onClick={assignSelected} disabled={!bulkOwner}>
              Assign
            </Button>
            <Button variant="danger" onClick={deleteSelected} disabled={deleting} className="ml-auto">
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </div>
        )}
      </div>

      <div className="max-h-[calc(100dvh-19rem)] min-h-72 overflow-auto rounded-lg border border-border bg-surface-raised">
        <table className="w-full min-w-[980px] border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-surface text-xs text-muted">
            <tr className="border-b border-border">
              <th scope="col" className="w-10 px-3 py-2.5">
                <input
                  type="checkbox"
                  aria-label="Select all leads"
                  checked={allSelected}
                  onChange={toggleAll}
                  disabled={leads.length === 0}
                />
              </th>
              <th scope="col" className={HEAD}>
                Company
              </th>
              <th scope="col" className={HEAD}>
                Contact
              </th>
              <th scope="col" className={HEAD}>
                Reach
              </th>
              <th scope="col" className={HEAD}>
                Status
              </th>
              <th scope="col" className={HEAD}>
                Owner
              </th>
              <SortHeader label="Lead score" column="leadScore" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              <SortHeader label="AI opp." column="aiOpportunityScore" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              <th scope="col" className={HEAD}>
                Site opp.
              </th>
              <SortHeader label="Added" column="createdAt" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
            </tr>
          </thead>
          <tbody>
            {loading && leads.length === 0 &&
              Array.from({ length: 8 }, (_, i) => (
                <tr key={i} className="border-b border-border last:border-0" aria-hidden>
                  <td className="px-3 py-3.5">
                    <Skeleton className="h-4 w-4" />
                  </td>
                  {Array.from({ length: 9 }, (_, j) => (
                    <td key={j} className="px-3 py-3.5">
                      <Skeleton className={cn("h-4", j === 0 ? "w-40" : "w-24")} />
                    </td>
                  ))}
                </tr>
              ))}

            {leads.map((lead) => {
              const contact = lead.company.contacts[0];
              const isSelected = selected.has(lead.id);
              return (
                <tr
                  key={lead.id}
                  className={cn(
                    "border-b border-border last:border-0 transition-colors hover:bg-surface/70",
                    isSelected && "bg-accent/8 hover:bg-accent/10",
                  )}
                >
                  <td className="px-3 py-3 align-top">
                    <input
                      type="checkbox"
                      aria-label={`Select ${lead.company.name}`}
                      checked={isSelected}
                      onChange={() => toggleSelected(lead.id)}
                    />
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div className="flex items-center gap-2">
                      <Link href={`/leads/${lead.id}`} className="font-medium hover:text-accent">
                        {lead.company.name}
                      </Link>
                      {lead.company.isDemo && <Badge tone="warning">Demo</Badge>}
                    </div>
                    <div className="mt-0.5 text-xs text-muted">
                      {lead.company.website ? (
                        <a
                          href={lead.company.website}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="text-accent hover:underline"
                        >
                          {lead.company.domain ?? "Visit site"}
                        </a>
                      ) : (
                        <span>No website</span>
                      )}
                    </div>
                    {(lead.company.industry || lead.company.location) && (
                      <div className="mt-0.5 text-xs text-muted">
                        {[lead.company.industry, lead.company.location].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 align-top">
                    {contact ? (
                      <>
                        <div className="font-medium">{contact.name}</div>
                        {contact.jobTitle && <div className="text-xs text-muted">{contact.jobTitle}</div>}
                        <Badge tone={SENIORITY_TONE[contact.seniority]} className="mt-1">
                          {SENIORITY_LABELS[contact.seniority]}
                        </Badge>
                      </>
                    ) : (
                      <span className="text-muted">No contact</span>
                    )}
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div className="max-w-[200px] truncate text-[13px]" title={contact?.email ?? undefined}>
                      {contact?.email ?? <span className="text-muted">No email</span>}
                    </div>
                    {contact?.phone && <div className="text-xs text-muted tabular-nums">{contact.phone}</div>}
                    <SocialLinks contact={contact} />
                  </td>
                  <td className="px-3 py-3 align-top">
                    <Badge tone={leadStatusTone(lead.status)}>{leadStatusLabel(lead.status)}</Badge>
                  </td>
                  <td className="px-3 py-3 align-top text-[13px]">{lead.owner?.name ?? <span className="text-muted">Unassigned</span>}</td>
                  <td className="px-3 py-3 align-top">
                    <ScoreCell value={lead.leadScore} />
                  </td>
                  <td className="px-3 py-3 align-top">
                    <ScoreCell value={lead.aiOpportunityScore} />
                  </td>
                  <td className="px-3 py-3 align-top">
                    <Badge tone={WEBSITE_OPP_TONE[lead.websiteOpportunityTier]}>
                      {WEBSITE_OPP_LABELS[lead.websiteOpportunityTier]}
                    </Badge>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 align-top text-xs text-muted">
                    <div className="tabular-nums">
                      {new Date(lead.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                    </div>
                    <div className="mt-0.5">{SOURCE_LABEL[lead.sourceType]}</div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {nextCursor && !loading && (
          <div className="flex justify-center border-t border-border p-3">
            <Button onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? "Loading…" : "Load more"}
            </Button>
          </div>
        )}

        {!loading && loadFailed && (
          <EmptyState
            icon={TriangleAlert}
            title="Couldn't load leads"
            description="The server didn't return the lead list. Check your connection and try again."
            action={<Button onClick={load}>Try again</Button>}
          />
        )}
        {!loading && !loadFailed && leads.length === 0 && filtersActive && (
          <EmptyState
            icon={SearchX}
            title="No leads match these filters"
            description="Try removing a filter or widening your search."
            action={<Button onClick={clearFilters}>Clear filters</Button>}
          />
        )}
        {!loading && !loadFailed && leads.length === 0 && !filtersActive && (
          <EmptyState
            icon={Users}
            title="No leads yet"
            description="Find businesses from a campaign, upload a CSV, or add a lead by hand."
            action={
              <div className="flex gap-2">
                <Link href="/campaigns" className={buttonClasses("primary")}>
                  Find leads
                </Link>
                <Link href="/leads/import" className={buttonClasses("secondary")}>
                  Upload CSV
                </Link>
              </div>
            }
          />
        )}
      </div>
    </div>
  );
}
