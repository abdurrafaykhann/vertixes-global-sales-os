"use client";

import type { ImportAnalysis } from "./import-types";

const OUTCOME_STYLES: Record<string, string> = {
  new: "bg-success/10 text-success",
  existing: "bg-warning/10 text-warning",
  invalid: "bg-danger/10 text-danger",
};

export function AnalysisSummary({ analysis }: { analysis: ImportAnalysis }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-4 gap-3">
        <div className="rounded-lg border border-border bg-surface-raised p-3">
          <div className="text-xs text-muted uppercase tracking-wider">Total rows</div>
          <div className="text-lg font-semibold mt-1">{analysis.totalRows}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface-raised p-3">
          <div className="text-xs text-muted uppercase tracking-wider">New leads</div>
          <div className="text-lg font-semibold mt-1 text-success">{analysis.newCount}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface-raised p-3">
          <div className="text-xs text-muted uppercase tracking-wider">Existing</div>
          <div className="text-lg font-semibold mt-1 text-warning">{analysis.existingCount}</div>
        </div>
        <div className="rounded-lg border border-border bg-surface-raised p-3">
          <div className="text-xs text-muted uppercase tracking-wider">Invalid</div>
          <div className="text-lg font-semibold mt-1 text-danger">{analysis.invalidCount}</div>
        </div>
      </div>

      {analysis.truncated && (
        <p className="text-xs text-warning">
          This file has more rows than the {analysis.totalRows}-row limit for one import — only the
          first {analysis.totalRows} rows will be processed. Split the file to import the rest.
        </p>
      )}

      <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto max-h-96">
        <table className="w-full text-sm min-w-[700px]">
          <thead className="bg-surface text-muted text-xs uppercase tracking-wider sticky top-0">
            <tr>
              <th className="text-left font-medium px-3 py-2">Row</th>
              <th className="text-left font-medium px-3 py-2">Company</th>
              <th className="text-left font-medium px-3 py-2">Contact</th>
              <th className="text-left font-medium px-3 py-2">Status</th>
              <th className="text-left font-medium px-3 py-2">Details</th>
            </tr>
          </thead>
          <tbody>
            {analysis.sampleRows.map((row) => (
              <tr key={row.rowIndex} className="border-t border-border">
                <td className="px-3 py-2 text-muted">{row.rowIndex + 1}</td>
                <td className="px-3 py-2">{row.mapped.company.name || "—"}</td>
                <td className="px-3 py-2 text-muted">{row.mapped.contact?.name ?? "—"}</td>
                <td className="px-3 py-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${OUTCOME_STYLES[row.outcome]}`}
                  >
                    {row.outcome}
                  </span>
                </td>
                <td className="px-3 py-2 text-xs text-muted">
                  {row.outcome === "invalid" && row.errors.join("; ")}
                  {row.outcome === "existing" && row.duplicateOf && `Matches: ${row.duplicateOf}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {analysis.sampleRows.length < analysis.totalRows && (
        <p className="text-xs text-muted">
          Showing {analysis.sampleRows.length} of {analysis.totalRows} rows. Counts above reflect
          every row in the file.
        </p>
      )}
    </div>
  );
}
