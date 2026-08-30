"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

interface SearchResult {
  type: "lead" | "agent" | "case_study" | "campaign";
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
}

const TYPE_LABELS: Record<string, string> = {
  lead: "Leads",
  agent: "Agents",
  case_study: "Case Studies",
  campaign: "Campaigns",
};

export function GlobalSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (query.trim().length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing stale results when the query is too short to search
      setResults([]);
      return;
    }
    const timeout = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`)
        .then((res) => res.json())
        .then((data) => setResults(data.results ?? []));
    }, 250);
    return () => clearTimeout(timeout);
  }, [query]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  function go(href: string) {
    setOpen(false);
    setQuery("");
    router.push(href);
  }

  const grouped = results.reduce<Record<string, SearchResult[]>>((acc, r) => {
    (acc[r.type] ??= []).push(r);
    return acc;
  }, {});

  return (
    <div ref={containerRef} className="relative w-72">
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "Enter" && results[0]) go(results[0].href);
        }}
        placeholder="Search leads, agents, case studies..."
        className="w-full rounded-md border border-border bg-surface px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
      />
      {open && query.trim().length >= 2 && (
        <div className="absolute z-20 mt-1 w-full rounded-md border border-border bg-background shadow-lg max-h-96 overflow-y-auto">
          {results.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted">No matches.</p>
          ) : (
            Object.entries(grouped).map(([type, items]) => (
              <div key={type}>
                <div className="px-3 py-1.5 text-[11px] uppercase tracking-wide text-muted bg-surface">
                  {TYPE_LABELS[type] ?? type}
                </div>
                {items.map((r) => (
                  <button
                    key={`${r.type}-${r.id}`}
                    onClick={() => go(r.href)}
                    className="block w-full text-left px-3 py-2 text-sm hover:bg-surface"
                  >
                    <div className="font-medium truncate">{r.title}</div>
                    {r.subtitle && <div className="text-xs text-muted truncate">{r.subtitle}</div>}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
