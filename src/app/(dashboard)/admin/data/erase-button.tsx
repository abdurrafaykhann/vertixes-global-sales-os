"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function EraseButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function run() {
    const typed = window.prompt(`This permanently erases "${name}" and the personal data of the people at it. It can't be undone.\n\nType the company's exact name to confirm:`);
    if (typed === null) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/companies/${id}/erase`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmName: typed }) });
      const json = await res.json().catch(() => null);
      if (!res.ok) setMessage({ ok: false, text: json?.error || `That didn't work (${res.status}).` });
      else {
        setMessage({ ok: true, text: `Erased. ${json.suppressedAddresses} address${json.suppressedAddresses === 1 ? "" : "es"} kept on the do-not-contact list.` });
        router.refresh();
      }
    } catch {
      setMessage({ ok: false, text: "Couldn't reach the server. Check your connection and try again." });
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="danger" onClick={run} disabled={busy}>{busy ? "Erasing…" : "Erase…"}</Button>
      {message && <p role={message.ok ? "status" : "alert"} className={`max-w-64 text-right text-xs ${message.ok ? "text-success" : "text-danger"}`}>{message.text}</p>}
    </div>
  );
}
