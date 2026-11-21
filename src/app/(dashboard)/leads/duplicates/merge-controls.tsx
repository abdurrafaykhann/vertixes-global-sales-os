"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

async function post(url: string, body?: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    if (res.ok) return null;
    const json = await res.json().catch(() => null);
    return (Array.isArray(json?.problems) && json.problems[0]) || json?.error || `That didn't work (${res.status}).`;
  } catch {
    return "Couldn't reach the server. Check your connection and try again.";
  }
}

/** Merge the other companies in a group into the one you keep. Nothing is deleted without a way back. */
export function MergeButton({ primaryId, primaryName, mergedId, mergedName }: { primaryId: string; primaryName: string; mergedId: string; mergedName: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    const ok = window.confirm(`Merge "${mergedName}" into "${primaryName}"?\n\nEvery contact, lead, email and note moves to "${primaryName}". You can undo this afterwards from this page.`);
    if (!ok) return;
    setBusy(true);
    setError(null);
    const err = await post("/api/duplicates/merge", { primaryId, mergedId });
    setBusy(false);
    if (err) setError(err);
    else router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" onClick={run} disabled={busy}>
        {busy ? "Merging…" : `Merge into ${primaryName}`}
      </Button>
      {error && (
        <p role="alert" className="max-w-64 text-right text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function UndoButton({ mergeId, name }: { mergeId: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!window.confirm(`Undo this merge? "${name}" comes back exactly as it was and its records move back.`)) return;
    setBusy(true);
    setError(null);
    const err = await post(`/api/duplicates/undo/${mergeId}`);
    setBusy(false);
    if (err) setError(err);
    else router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="ghost" onClick={run} disabled={busy}>
        {busy ? "Undoing…" : "Undo"}
      </Button>
      {error && (
        <p role="alert" className="max-w-64 text-right text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
