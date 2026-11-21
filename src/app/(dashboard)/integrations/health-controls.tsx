"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

async function post(url: string): Promise<{ error: string | null; json: unknown }> {
  try {
    const res = await fetch(url, { method: "POST" });
    const json = await res.json().catch(() => null);
    if (res.ok) return { error: null, json };
    return { error: (Array.isArray(json?.problems) && json.problems[0]) || json?.error || `That didn't work (${res.status}).`, json };
  } catch {
    return { error: "Couldn't reach the server. Check your connection and try again.", json: null };
  }
}

export function CheckNowButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    setError(null);
    const r = await post("/api/integrations/health");
    setBusy(false);
    if (r.error) setError(r.error);
    else router.refresh();
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" onClick={run} disabled={busy}>
        {busy ? "Checking…" : "Check now"}
      </Button>
      {error && <p role="alert" className="max-w-64 text-right text-xs text-danger">{error}</p>}
    </div>
  );
}

export function RotateButton({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  async function run() {
    if (!window.confirm("Re-encrypt every stored credential under the active key version?\n\nEach one is checked after re-encryption, and any that can't be rotated is left exactly as it is.")) return;
    setBusy(true);
    setMessage(null);
    const r = await post("/api/integrations/vault/rotate");
    setBusy(false);
    if (r.error) return setMessage({ ok: false, text: r.error });
    const rep = r.json as { rotated: number; alreadyCurrent: number; failed: unknown[] };
    setMessage({ ok: rep.failed.length === 0, text: `${rep.rotated} rotated, ${rep.alreadyCurrent} already current${rep.failed.length ? `, ${rep.failed.length} could not be rotated (left unchanged)` : ""}.` });
    router.refresh();
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="secondary" onClick={run} disabled={busy || disabled}>
        {busy ? "Rotating…" : "Re-encrypt credentials"}
      </Button>
      {message && <p role={message.ok ? "status" : "alert"} className={`max-w-72 text-right text-xs ${message.ok ? "text-success" : "text-danger"}`}>{message.text}</p>}
    </div>
  );
}
