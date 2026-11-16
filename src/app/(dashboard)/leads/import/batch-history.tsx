"use client";

import { useEffect, useState } from "react";
import type { ImportBatchRow } from "./import-types";

const STATUS_STYLES: Record<string, string> = {
  COMPLETED: "bg-success/10 text-success",
  FAILED: "bg-danger/10 text-danger",
  IMPORTING: "bg-warning/10 text-warning",
  VALIDATING: "bg-warning/10 text-warning",
  QUEUED: "bg-surface text-muted",
  CANCELLED: "bg-surface text-muted",
};

export function BatchHistory() {
  const [batches, setBatches] = useState<ImportBatchRow[] | null>(null);

  useEffect(() => {
    fetch("/api/leads/import")
      .then((r) => r.json())
      .then((d) => setBatches(d.batches ?? []));
  }, []);

  if (!batches || batches.length === 0) return null;

  return (
    <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
      <div className="px-4 py-3 border-b border-border">
        <h2 className="text-sm font-semibold tracking-tight">Past Imports</h2>
      </div>
      <table className="w-full text-sm min-w-[700px]">
        <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
          <tr>
            <th className="text-left font-medium px-4 py-2">Batch</th>
            <th className="text-left font-medium px-4 py-2">File</th>
            <th className="text-left font-medium px-4 py-2">Status</th>
            <th className="text-left font-medium px-4 py-2">Results</th>
            <th className="text-left font-medium px-4 py-2">Date</th>
          </tr>
        </thead>
        <tbody>
          {batches.map((b) => (
            <tr key={b.id} className="border-t border-border">
              <td className="px-4 py-2 font-medium">
                {b.name}
                {b.campaign && <span className="text-xs text-muted"> · {b.campaign.name}</span>}
              </td>
              <td className="px-4 py-2 text-muted">{b.fileName}</td>
              <td className="px-4 py-2">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLES[b.status]}`}>
                  {b.status}
                </span>
              </td>
              <td className="px-4 py-2 text-muted text-xs">
                {b.importedCount} imported · {b.updatedCount} updated · {b.duplicateCount} skipped ·{" "}
                {b.invalidCount} invalid / {b.totalRows} rows
              </td>
              <td className="px-4 py-2 text-muted text-xs">{new Date(b.createdAt).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
