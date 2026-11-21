"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";

async function post(url: string, body: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return null;
    const json = await res.json().catch(() => null);
    return json?.error ?? `That didn't work (${res.status}).`;
  } catch {
    return "Couldn't reach the server. Check your connection and try again.";
  }
}

/** Reads the mailbox now instead of waiting for the next scheduled check. Nothing in the mailbox is changed. */
export function CheckNowButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/conversations/check-inbox", { method: "POST" });
      const json = await res.json().catch(() => null);
      if (!res.ok) setNote(json?.error ?? "The inbox check failed.");
      else setNote(`Checked: ${json.total} new message${json.total === 1 ? "" : "s"}, ${json.processed} repl${json.processed === 1 ? "y" : "ies"} handled.`);
      router.refresh();
    } catch {
      setNote("Couldn't reach the server.");
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button onClick={run} disabled={busy}>
        <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} aria-hidden />
        {busy ? "Checking…" : "Check now"}
      </Button>
      {note && (
        <p role="status" className="max-w-72 text-right text-xs text-muted">
          {note}
        </p>
      )}
    </div>
  );
}

/** For a message we couldn't place: attach it to a lead's sent email, or dismiss it. */
export function UnmatchedActions({ mailId, targets }: { mailId: string; targets: { id: string; label: string }[] }) {
  const router = useRouter();
  const [outreachId, setOutreachId] = useState("");
  const [busy, setBusy] = useState<"attribute" | "ignore" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(action: "attribute" | "ignore") {
    if (action === "ignore" && !window.confirm("Ignore this message? Its text will be deleted from the app (your mailbox is not touched).")) return;
    setBusy(action);
    setError(null);
    const err = await post(`/api/inbox/${mailId}`, action === "attribute" ? { action, outreachId } : { action });
    setBusy(null);
    if (err) setError(err);
    else router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Attach to the email this replies to" value={outreachId} onChange={(e) => setOutreachId(e.target.value)} className="max-w-64">
          <option value="">Attach to…</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </Select>
        <Button size="sm" variant="primary" onClick={() => act("attribute")} disabled={!outreachId || busy !== null}>
          {busy === "attribute" ? "Attaching…" : "Attach"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => act("ignore")} disabled={busy !== null}>
          Ignore
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
