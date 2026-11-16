"use client";

import { useEffect, useState } from "react";

interface OutreachConfig {
  dailySendLimit: number;
  followUpDayOffsets: number[];
  usage: { used: number; limit: number; remaining: number };
}

export function OutreachControls() {
  const [config, setConfig] = useState<OutreachConfig | null>(null);
  const [limitInput, setLimitInput] = useState("");
  const [offsetsInput, setOffsetsInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/settings/outreach")
      .then((res) => res.json())
      .then((data: OutreachConfig) => {
        setConfig(data);
        setLimitInput(String(data.dailySendLimit));
        setOffsetsInput(data.followUpDayOffsets.join(", "));
      });
  }, []);

  if (!config) return null;

  async function save() {
    setSaving(true);
    setError(null);
    const offsets = offsetsInput
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);

    const res = await fetch("/api/settings/outreach", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dailySendLimit: Number(limitInput), followUpDayOffsets: offsets }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error?.formErrors?.[0] ?? "Could not save — check the values.");
      return;
    }
    setConfig((c) => (c ? { ...c, ...data } : c));
  }

  return (
    <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
      <div>
        <div className="text-sm font-medium">Outreach sending</div>
        <p className="text-sm text-muted mt-1">
          One daily limit is shared across initial outreach and follow-up sends — it never exceeds
          this even if requested elsewhere.
        </p>
      </div>
      <div className="text-xs text-muted">
        Sent today: <span className="font-medium text-foreground">{config.usage.used}</span> /{" "}
        {config.usage.limit}
      </div>
      <label className="flex items-center gap-2 text-sm">
        Daily send limit
        <input
          type="number"
          min={0}
          value={limitInput}
          onChange={(e) => setLimitInput(e.target.value)}
          className="w-24 rounded-md border border-border-strong px-2 py-1 text-right text-sm"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Follow-up day offsets (comma-separated, increasing)
        <input
          value={offsetsInput}
          onChange={(e) => setOffsetsInput(e.target.value)}
          placeholder="3, 7, 14"
          className="rounded-md border border-border-strong px-2 py-1 text-sm"
        />
      </label>
      {error && <div className="text-xs text-danger">{error}</div>}
      <button
        onClick={save}
        disabled={saving}
        className="self-start rounded-md bg-accent text-accent-foreground text-sm font-medium px-3 py-1.5 disabled:opacity-60"
      >
        {saving ? "Saving..." : "Save"}
      </button>
    </div>
  );
}
