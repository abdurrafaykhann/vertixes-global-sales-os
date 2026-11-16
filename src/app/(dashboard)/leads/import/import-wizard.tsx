"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ColumnMapper } from "./column-mapper";
import { AnalysisSummary } from "./analysis-summary";
import { BatchHistory } from "./batch-history";
import type { PreviewResponse, ImportAnalysis, ImportBatchRow } from "./import-types";

type Step = "upload" | "map" | "analyze" | "confirm" | "importing" | "results";

interface CampaignOption {
  id: string;
  name: string;
}

export function ImportWizard() {
  const [step, setStep] = useState<Step>("upload");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const [batchName, setBatchName] = useState("");
  const [duplicateStrategy, setDuplicateStrategy] = useState<"skip" | "update">("skip");
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [campaignId, setCampaignId] = useState("");
  const [autoPipeline, setAutoPipeline] = useState(false);
  const [starting, setStarting] = useState(false);

  const [batch, setBatch] = useState<ImportBatchRow | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    fetch("/api/campaigns")
      .then((r) => r.json())
      .then((d) => setCampaigns(d.campaigns ?? []));
  }, []);

  async function onFileSelected(file: File) {
    setError(null);
    setUploading(true);

    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/leads/import/preview", { method: "POST", body: form });
    const data = await res.json();

    setUploading(false);

    if (!res.ok) {
      setError(data.error ?? "Could not read this file.");
      return;
    }

    setPreview(data);
    setMapping(data.suggestedMapping ?? {});
    setBatchName(data.fileName.replace(/\.csv$/i, ""));
    setStep("map");
  }

  async function runAnalysis() {
    if (!preview) return;
    setAnalyzing(true);
    setError(null);

    const res = await fetch("/api/leads/import/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csvText: preview.csvText, columnMapping: mapping }),
    });
    const data = await res.json();
    setAnalyzing(false);

    if (!res.ok) {
      setError(data.error ?? "Could not validate this file.");
      return;
    }

    setAnalysis(data.analysis);
    setStep("analyze");
  }

  const pollBatch = useCallback((batchId: string) => {
    pollRef.current = setInterval(async () => {
      const res = await fetch(`/api/leads/import/${batchId}`);
      const data = await res.json();
      setBatch(data.batch);
      if (["COMPLETED", "FAILED", "CANCELLED"].includes(data.batch.status)) {
        if (pollRef.current) clearInterval(pollRef.current);
        setStep("results");
      }
    }, 1200);
  }, []);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  async function confirmImport() {
    if (!preview) return;
    setStarting(true);
    setError(null);

    const res = await fetch("/api/leads/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: batchName || preview.fileName,
        fileName: preview.fileName,
        csvText: preview.csvText,
        columnMapping: mapping,
        duplicateStrategy,
        campaignId: campaignId || undefined,
        autoPipeline,
      }),
    });
    const data = await res.json();
    setStarting(false);

    if (!res.ok) {
      setError(data.error ?? "Could not start import.");
      return;
    }

    setBatch(data.batch);
    setStep("importing");
    pollBatch(data.batch.id);
  }

  const requiredMapped = Boolean(mapping.companyName);

  return (
    <div className="flex flex-col gap-6 p-8 max-w-3xl">
      <div>
        <Link href="/leads" className="text-sm text-muted hover:text-foreground">
          ← Leads
        </Link>
        <h1 className="text-xl font-semibold mt-2">Import Leads from CSV</h1>
        <p className="text-sm text-muted mt-1">
          Upload → Preview → Column Mapping → Validation → Duplicate Detection → Import
        </p>
      </div>

      <div className="flex items-center gap-2 text-xs text-muted">
        {(["upload", "map", "analyze", "confirm", "importing", "results"] as Step[]).map((s, i) => (
          <span key={s} className="flex items-center gap-2">
            <span
              aria-current={step === s ? "step" : undefined}
              aria-label={`Step ${i + 1} of 6${step === s ? " (current)" : ""}`}
              className={`rounded-full h-5 w-5 flex items-center justify-center text-[10px] ${
                step === s ? "bg-accent text-accent-foreground" : "bg-surface text-muted"
              }`}
            >
              {i + 1}
            </span>
            {i < 5 && (
              <span aria-hidden className="text-border-strong">
                —
              </span>
            )}
          </span>
        ))}
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      {step === "upload" && (
        <div className="rounded-lg border border-dashed border-border p-10 flex flex-col items-center gap-4">
          <p className="text-sm text-muted text-center">
            Select a .csv file exported from a scraper, spreadsheet, or another CRM. Nothing is
            imported until you review and confirm.
          </p>
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFileSelected(file);
            }}
            className="text-sm"
          />
          {uploading && <p className="text-xs text-muted">Reading file...</p>}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- API route file download, not a page navigation */}
          <a
            href="/api/leads/import/template"
            className="text-xs text-accent hover:underline"
          >
            Download CSV template
          </a>
        </div>
      )}

      {step === "upload" && <BatchHistory />}

      {step === "map" && preview && (
        <div className="flex flex-col gap-5">
          <div className="rounded-lg border border-border bg-surface-raised p-4 text-sm">
            <p className="font-medium">{preview.fileName}</p>
            <p className="text-muted mt-1">
              {preview.totalRows} rows detected · {preview.headers.length} columns
            </p>
          </div>

          <div className="rounded-lg border border-border bg-surface-raised overflow-x-auto">
            <table className="w-full text-xs min-w-[500px]">
              <thead className="bg-surface text-muted uppercase tracking-wider">
                <tr>
                  {preview.headers.map((h) => (
                    <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.sampleRows.slice(0, 5).map((row, i) => (
                  <tr key={i} className="border-t border-border">
                    {preview.headers.map((h) => (
                      <td key={h} className="px-3 py-2 whitespace-nowrap text-muted">
                        {row[h]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-border bg-surface-raised p-4">
            <h2 className="text-sm font-semibold tracking-tight mb-3">Map columns to fields</h2>
            <ColumnMapper headers={preview.headers} mapping={mapping} onChange={setMapping} />
          </div>

          <div className="flex justify-between">
            <button
              onClick={() => setStep("upload")}
              className="rounded-md border border-border-strong px-4 py-2 text-sm text-muted"
            >
              Back
            </button>
            <button
              onClick={runAnalysis}
              disabled={!requiredMapped || analyzing}
              className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-4 py-2 disabled:opacity-60"
            >
              {analyzing ? "Validating..." : "Validate & Check Duplicates"}
            </button>
          </div>
          {!requiredMapped && (
            <p className="text-xs text-warning">Map at least Company Name to continue.</p>
          )}
        </div>
      )}

      {step === "analyze" && analysis && (
        <div className="flex flex-col gap-5">
          <AnalysisSummary analysis={analysis} />

          <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
            <h2 className="text-sm font-semibold tracking-tight">Import options</h2>
            <label className="flex flex-col gap-1 text-sm">
              Batch name
              <input
                value={batchName}
                onChange={(e) => setBatchName(e.target.value)}
                className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Assign to campaign
              <select
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm"
              >
                <option value="">No campaign</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              For {analysis.existingCount} existing matches
              <select
                value={duplicateStrategy}
                onChange={(e) => setDuplicateStrategy(e.target.value as "skip" | "update")}
                className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm"
              >
                <option value="skip">Skip existing — don&apos;t change existing records</option>
                <option value="update">Update existing — fill in blank fields only</option>
              </select>
            </label>
            <label className="flex items-start gap-2 text-sm mt-1">
              <input
                type="checkbox"
                checked={autoPipeline}
                onChange={(e) => setAutoPipeline(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <span className="font-medium">Run full pipeline automatically</span>
                <span className="block text-xs text-muted mt-0.5">
                  Qualify → Research → Problem Discovery → Draft Outreach for every lead in this
                  file, one after another, without touching each one by hand. Drafts still stop at
                  Pending Approval — nothing is ever sent automatically. This can take a while for
                  large files since each lead runs several AI calls in sequence.
                </span>
              </span>
            </label>
          </div>

          <div className="flex justify-between">
            <button
              onClick={() => setStep("map")}
              className="rounded-md border border-border-strong px-4 py-2 text-sm text-muted"
            >
              Back
            </button>
            <button
              onClick={() => setStep("confirm")}
              className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-4 py-2"
            >
              Review &amp; Import
            </button>
          </div>
        </div>
      )}

      {step === "confirm" && analysis && (
        <div className="flex flex-col gap-5">
          <div className="rounded-lg border border-border bg-surface-raised p-5">
            <h2 className="text-sm font-semibold tracking-tight mb-3">Confirm import</h2>
            <p className="text-sm text-muted">
              About to import <span className="font-medium text-foreground">{analysis.newCount}</span>{" "}
              new leads and {duplicateStrategy === "update" ? "update" : "skip"}{" "}
              <span className="font-medium text-foreground">{analysis.existingCount}</span> existing
              matches. <span className="font-medium text-foreground">{analysis.invalidCount}</span>{" "}
              invalid rows will be skipped.
            </p>
            <p className="text-sm text-muted mt-2">
              Campaign: {campaigns.find((c) => c.id === campaignId)?.name ?? "None"}
            </p>
            {autoPipeline && (
              <p className="text-sm text-accent mt-2">
                Auto-pipeline is on — every imported lead will be qualified, researched, and drafted
                for outreach automatically after import finishes.
              </p>
            )}
          </div>

          <div className="flex justify-between">
            <button
              onClick={() => setStep("analyze")}
              className="rounded-md border border-border-strong px-4 py-2 text-sm text-muted"
            >
              Back
            </button>
            <button
              onClick={confirmImport}
              disabled={starting}
              className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-4 py-2 disabled:opacity-60"
            >
              {starting ? "Starting..." : `Import ${analysis.newCount + analysis.existingCount} Leads`}
            </button>
          </div>
        </div>
      )}

      {step === "importing" && batch && (
        <div className="rounded-lg border border-border bg-surface-raised p-8 flex flex-col items-center gap-3">
          <p className="text-sm font-medium">{batch.status === "VALIDATING" ? "Validating..." : "Importing..."}</p>
          <div className="w-full h-2 rounded-full bg-surface overflow-hidden">
            <div className="h-full bg-accent transition-all" style={{ width: `${batch.progress}%` }} />
          </div>
          <p className="text-xs text-muted">{batch.progress}%</p>
        </div>
      )}

      {step === "results" && batch && (
        <div className="flex flex-col gap-5">
          <div className="rounded-lg border border-success/30 bg-success/5 p-6 text-center">
            <h2 className="text-lg font-semibold">Import Complete</h2>
            <p className="text-sm text-muted mt-2">
              {batch.importedCount} leads imported · {batch.updatedCount} updated ·{" "}
              {batch.duplicateCount} duplicates skipped · {batch.invalidCount} invalid ·{" "}
              {batch.totalRows} total rows
            </p>
          </div>
          <div className="flex gap-3 justify-center">
            <Link
              href="/leads"
              className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-4 py-2"
            >
              View Imported Leads
            </Link>
            <button
              onClick={() => {
                setStep("upload");
                setPreview(null);
                setAnalysis(null);
                setBatch(null);
                setMapping({});
                setAutoPipeline(false);
              }}
              className="rounded-md border border-border px-4 py-2 text-sm"
            >
              Import Another File
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
