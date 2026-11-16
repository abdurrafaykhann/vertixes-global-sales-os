"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { WebsiteConceptListRow } from "./website-concept-type";

const STATUS_STYLES: Record<string, string> = {
  GENERATING: "bg-warning/10 text-warning",
  READY: "bg-success/10 text-success",
  FAILED: "bg-danger/10 text-danger",
};

export function WebsiteConceptsTable() {
  const [concepts, setConcepts] = useState<WebsiteConceptListRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/website-concepts")
      .then((res) => res.json())
      .then((data) => setConcepts(data.concepts ?? []))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-muted">Loading...</div>;

  if (concepts.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
        No website concepts generated yet — start one from a lead&apos;s detail page.
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
      <table className="w-full text-sm min-w-[900px]">
        <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
          <tr>
            <th className="text-left font-medium px-4 py-3">Company</th>
            <th className="text-left font-medium px-4 py-3">Headline</th>
            <th className="text-left font-medium px-4 py-3">Type</th>
            <th className="text-left font-medium px-4 py-3">Status</th>
            <th className="text-left font-medium px-4 py-3">Preview</th>
            <th className="text-left font-medium px-4 py-3">Generated</th>
          </tr>
        </thead>
        <tbody>
          {concepts.map((c) => (
            <tr key={c.id} className="border-t border-border hover:bg-surface/60">
              <td className="px-4 py-3">
                {c.lead ? (
                  <Link href={`/leads/${c.lead.id}`} className="font-medium hover:text-accent">
                    {c.company.name}
                  </Link>
                ) : (
                  <span className="font-medium">{c.company.name}</span>
                )}
                <div className="text-xs text-muted">{c.company.industry ?? ""}</div>
              </td>
              <td className="px-4 py-3 text-muted max-w-sm truncate">{c.headline ?? c.errorMessage ?? "—"}</td>
              <td className="px-4 py-3 text-muted">{c.company.website ? "Redesign" : "New site"}</td>
              <td className="px-4 py-3">
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLES[c.status]}`}>
                  {c.status}
                </span>
              </td>
              <td className="px-4 py-3">
                {c.status === "READY" ? (
                  <a href={c.previewUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline text-xs">
                    View
                  </a>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </td>
              <td className="px-4 py-3 text-muted">{new Date(c.createdAt).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
