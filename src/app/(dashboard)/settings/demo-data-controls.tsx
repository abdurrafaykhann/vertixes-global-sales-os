"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function DemoDataControls() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function onDelete() {
    setBusy(true);
    await fetch("/api/demo-data", { method: "DELETE" });
    setBusy(false);
    setConfirming(false);
    router.refresh();
  }

  return (
    <div className="rounded-lg border border-border bg-surface-raised p-4 flex items-center justify-between">
      <div>
        <div className="text-sm font-medium">Demo data</div>
        <p className="text-sm text-muted mt-1">
          Seeded companies, contacts, campaigns, and leads flagged as demo data. Remove them once
          you&apos;re populating the system with real prospects.
        </p>
      </div>
      {confirming ? (
        <div className="flex gap-2">
          <button
            onClick={() => setConfirming(false)}
            className="rounded-md border border-border-strong px-3 py-1.5 text-sm text-muted"
          >
            Cancel
          </button>
          <button
            onClick={onDelete}
            disabled={busy}
            className="rounded-md bg-danger text-danger-foreground text-sm font-medium px-3 py-1.5 disabled:opacity-60"
          >
            {busy ? "Deleting..." : "Confirm delete"}
          </button>
        </div>
      ) : (
        <button
          onClick={() => setConfirming(true)}
          className="rounded-md border border-border-strong px-3 py-1.5 text-sm"
        >
          Delete demo data
        </button>
      )}
    </div>
  );
}
