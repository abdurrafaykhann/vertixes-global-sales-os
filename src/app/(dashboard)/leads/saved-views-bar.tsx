"use client";

import { useCallback, useEffect, useState } from "react";
import { Bookmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";

/** The lead filters and sort, as stored in a saved view. Mirrors the server's schema. */
export interface ViewQuery {
  search?: string;
  status?: string;
  industry?: string;
  minLeadScore?: number;
  contactSeniority?: "DECISION_MAKER" | "TEAM_MEMBER" | "UNKNOWN";
  hasLinkedIn?: boolean;
  websiteOpportunityTier?: "NONE" | "LOW" | "MEDIUM" | "HIGH";
  ownerId?: string;
  campaignId?: string;
  sortBy?: "createdAt" | "leadScore" | "aiOpportunityScore" | "websiteScore";
  sortDir?: "asc" | "desc";
}

interface ViewRow {
  id: string;
  name: string;
  shared: boolean;
  mine: boolean;
  ownerName: string | null;
  query: ViewQuery;
}

/** Apply, save and delete named sets of filters. Saving captures whatever the list is currently showing. */
export function SavedViewsBar({ current, onApply }: { current: ViewQuery; onApply: (q: ViewQuery) => void }) {
  const [views, setViews] = useState<ViewRow[]>([]);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/saved-views");
      const json = await res.json();
      setViews(json.views ?? []);
    } catch {
      setViews([]);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load();
  }, [load]);

  async function save() {
    const name = window.prompt("Name this view");
    if (!name?.trim()) return;
    const shared = window.confirm("Share this view with everyone? (OK = share, Cancel = keep it just for you)");
    setBusy(true);
    setError(null);
    const res = await fetch("/api/saved-views", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, query: current, shared }) });
    setBusy(false);
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      setError((Array.isArray(json?.problems) && json.problems[0]) || json?.error || "Couldn't save the view.");
      return;
    }
    const json = await res.json();
    await load();
    setSelected(json.view?.id ?? "");
  }

  async function remove() {
    const v = views.find((x) => x.id === selected);
    if (!v || !window.confirm(`Delete the view "${v.name}"?`)) return;
    setBusy(true);
    const res = await fetch(`/api/saved-views/${v.id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      setError(json?.error ?? "Couldn't delete the view.");
      return;
    }
    setSelected("");
    await load();
  }

  const chosen = views.find((v) => v.id === selected);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Bookmark className="h-4 w-4 text-muted" aria-hidden />
      <Select
        aria-label="Saved views"
        value={selected}
        className="min-w-0 max-w-56"
        onChange={(e) => {
          setSelected(e.target.value);
          const v = views.find((x) => x.id === e.target.value);
          if (v) onApply(v.query);
        }}
      >
        <option value="">Saved views…</option>
        {views.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
            {v.shared && !v.mine ? ` (shared by ${v.ownerName ?? "someone"})` : v.shared ? " (shared)" : ""}
          </option>
        ))}
      </Select>
      <Button size="sm" onClick={save} disabled={busy}>
        Save current filters
      </Button>
      {chosen?.mine && (
        <Button size="sm" variant="ghost" onClick={remove} disabled={busy}>
          Delete view
        </Button>
      )}
      {error && (
        <span role="alert" className="text-[13px] text-danger">
          {error}
        </span>
      )}
    </div>
  );
}
