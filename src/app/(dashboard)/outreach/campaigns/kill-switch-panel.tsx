"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { OctagonX, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { callApi } from "./api-client";

/** The global outbound kill switch. While it is on, no outreach or follow-up leaves the system. */
export function KillSwitchPanel({ on, reason, at }: { on: boolean; reason: string | null; at: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function set(next: boolean) {
    if (next && !window.confirm("Stop ALL outbound outreach and follow-ups right now? Nothing will be sent until you turn this off.")) return;
    setBusy(true);
    setError(null);
    const res = await callApi("/api/outreach/kill-switch", "POST", { on: next, reason: next ? "Turned on from the Outreach campaigns page" : undefined });
    setBusy(false);
    if (!res.ok) setError(res.problems.join(" "));
    else router.refresh();
  }

  return (
    <div
      role="region"
      aria-label="Outbound kill switch"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 ${on ? "border-danger/50 bg-danger/10" : "border-border bg-surface-raised"}`}
    >
      <div className="flex items-start gap-3">
        {on ? <OctagonX className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden /> : <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />}
        <div className="text-sm">
          <p className="font-medium">{on ? "Kill switch is ON. All outbound email is stopped." : "Outbound email is allowed"}</p>
          <p className="text-[13px] text-muted">
            {on
              ? `Nothing is being drafted or sent${at ? ` (since ${new Date(at).toLocaleString()})` : ""}. ${reason ?? ""}`
              : "Campaigns send only inside their windows and caps, and only what a person has approved. This stops everything instantly."}
          </p>
          {error && <p role="alert" className="mt-1 text-[13px] text-danger">{error}</p>}
        </div>
      </div>
      <Button variant={on ? "primary" : "danger"} onClick={() => set(!on)} disabled={busy}>
        {busy ? "Working…" : on ? "Turn off" : "Stop all sending"}
      </Button>
    </div>
  );
}
