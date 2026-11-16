"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ACTIVITY_TYPES, activityTypeLabel, type ActivityRow } from "./activity-type";

export function ActivityFeed() {
  const [items, setItems] = useState<ActivityRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (type) params.set("type", type);
    if (search) params.set("search", search);
    const res = await fetch(`/api/activity?${params.toString()}`);
    const data = await res.json();
    setItems(data.items ?? []);
    setNextCursor(data.nextCursor ?? null);
    setLoading(false);
  }, [type, search]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount / filter change
    load();
  }, [load]);

  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    const params = new URLSearchParams();
    if (type) params.set("type", type);
    if (search) params.set("search", search);
    params.set("cursor", nextCursor);
    const res = await fetch(`/api/activity?${params.toString()}`);
    const data = await res.json();
    setItems((prev) => [...prev, ...(data.items ?? [])]);
    setNextCursor(data.nextCursor ?? null);
    setLoadingMore(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search company or message..."
          className="w-72 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-sm"
        >
          <option value="">All types</option>
          {ACTIVITY_TYPES.map((t) => (
            <option key={t} value={t}>
              {activityTypeLabel(t)}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="text-sm text-muted">Loading...</div>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
          No activity yet.
        </div>
      ) : (
        <div className="rounded-lg border border-border divide-y divide-border">
          {items.map((a) => (
            <div key={a.id} className="px-4 py-3 flex gap-3 text-sm">
              <span className="text-muted whitespace-nowrap w-40 shrink-0">
                {new Date(a.createdAt).toLocaleString()}
              </span>
              <span className="text-muted whitespace-nowrap w-44 shrink-0">{activityTypeLabel(a.type)}</span>
              <span className="flex-1">
                {a.company && a.leadId ? (
                  <Link href={`/leads/${a.leadId}`} className="font-medium hover:text-accent">
                    {a.company.name}
                  </Link>
                ) : a.company ? (
                  <span className="font-medium">{a.company.name}</span>
                ) : null}
                {a.company ? ": " : ""}
                {a.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {nextCursor && (
        <button
          onClick={loadMore}
          disabled={loadingMore}
          className="self-center rounded-md border border-border-strong px-4 py-1.5 text-sm text-muted disabled:opacity-60"
        >
          {loadingMore ? "Loading..." : "Load more"}
        </button>
      )}
    </div>
  );
}
