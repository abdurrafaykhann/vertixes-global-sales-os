"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

async function call(url: string, method: "POST" | "DELETE", body?: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (res.ok) return null;
    const json = await res.json().catch(() => null);
    return (Array.isArray(json?.problems) && json.problems[0]) || json?.error || `That didn't work (${res.status}).`;
  } catch {
    return "Couldn't reach the server. Check your connection and try again.";
  }
}

export function AddEntryForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const value = String(f.get("value") ?? "").trim();
    setBusy(true);
    setError(null);
    setDone(null);
    // An @ means an address; anything else is treated as a whole domain.
    const err = await call("/api/suppression", "POST", { ...(value.includes("@") ? { email: value } : { domain: value }), note: String(f.get("note") ?? "") || undefined });
    setBusy(false);
    if (err) return setError(err);
    form.reset();
    setDone(`${value} will never be emailed.`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3 px-5 py-4">
      <label className="flex flex-col gap-1 text-[13px] text-muted">
        Email address, or a domain such as example.com
        <Input name="value" required className="w-72" autoComplete="off" />
      </label>
      <label className="flex flex-col gap-1 text-[13px] text-muted">
        Note (optional)
        <Input name="note" maxLength={300} className="w-64" autoComplete="off" />
      </label>
      <Button type="submit" variant="primary" disabled={busy}>{busy ? "Adding…" : "Add to the list"}</Button>
      {error && <p role="alert" className="w-full text-sm text-danger">{error}</p>}
      {done && <p role="status" className="w-full text-sm text-success">{done}</p>}
    </form>
  );
}

export function RemoveEntryButton({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!window.confirm(`Remove ${label} from the do-not-contact list?\n\nThey can be emailed again. Only do this if the entry was added in error.`)) return;
    setBusy(true);
    setError(null);
    const err = await call(`/api/suppression/${id}`, "DELETE");
    setBusy(false);
    if (err) setError(err);
    else router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="secondary" onClick={run} disabled={busy}>{busy ? "Removing…" : "Remove"}</Button>
      {error && <p role="alert" className="max-w-56 text-right text-xs text-danger">{error}</p>}
    </div>
  );
}
