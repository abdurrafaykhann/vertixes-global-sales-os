"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { LEAD_STATUS_LABELS, LEAD_STATUS_ORDER } from "@/lib/lead-status";
import { Select } from "@/components/ui/input";

export function StatusChanger({ leadId, status }: { leadId: string; status: string }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: e.target.value }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      router.refresh();
    } catch {
      // The select is controlled by the server value, so it snaps back to the real status.
      setError("Couldn't update the status. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Select aria-label="Lead status" value={status} onChange={onChange} disabled={saving}>
        {LEAD_STATUS_ORDER.map((s) => (
          <option key={s} value={s}>
            {LEAD_STATUS_LABELS[s]}
          </option>
        ))}
      </Select>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
