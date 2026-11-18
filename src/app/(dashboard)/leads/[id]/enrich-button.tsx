"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Looks for real contact details on the company's own website. Says plainly what it did or couldn't do. */
export function EnrichButton({ leadId, hasWebsite }: { leadId: string; hasWebsite: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);

  async function run() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/leads/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadIds: [leadId] }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.kind !== "sync") throw new Error("failed");
      const status = data.result.status as string;
      setNote({ text: data.result.message, ok: status === "enriched" || status === "nothing_new" });
      router.refresh();
    } catch {
      setNote({ text: "Enrichment didn't finish. Try again in a moment.", ok: false });
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <Button
        size="sm"
        onClick={run}
        disabled={busy || !hasWebsite}
        title={hasWebsite ? "Look for emails, phone numbers and social links on the company's own website" : "Add a website to this company first"}
      >
        <Search className="h-3.5 w-3.5" aria-hidden />
        {busy ? "Checking site…" : "Find contact details"}
      </Button>
      {note && (
        <p role="status" className={`max-w-64 text-right text-xs ${note.ok ? "text-muted" : "text-danger"}`}>
          {note.text}
        </p>
      )}
    </div>
  );
}
