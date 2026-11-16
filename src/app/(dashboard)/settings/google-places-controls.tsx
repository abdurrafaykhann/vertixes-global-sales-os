"use client";

import { useEffect, useState } from "react";

interface Usage {
  used: number;
  cap: number;
  remaining: number;
}

export function GooglePlacesControls() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [capInput, setCapInput] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/settings/google-places")
      .then((res) => res.json())
      .then((data: Usage) => {
        setUsage(data);
        setCapInput(String(data.cap));
      });
  }, []);

  if (!usage) return null;

  async function save() {
    const cap = Number(capInput);
    if (!Number.isFinite(cap) || cap < 0) return;
    setSaving(true);
    const res = await fetch("/api/settings/google-places", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cap }),
    });
    if (res.ok) setUsage(await res.json());
    setSaving(false);
  }

  return (
    <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
      <div>
        <div className="text-sm font-medium">Google Places usage cap</div>
        <p className="text-sm text-muted mt-1">
          Place Details lookups (the call that fetches a real website/phone) cost money past
          Google&apos;s free monthly allowance (1,000 calls/month as of Google&apos;s 2025 pricing).
          Discovery stops and falls back to free OpenStreetMap once this cap is hit — it will never
          silently start billing you.
        </p>
      </div>
      <div className="flex items-center gap-4 text-sm">
        <span className="text-muted">
          Used this month: <span className="font-medium text-foreground">{usage.used}</span> /{" "}
          {usage.cap}
        </span>
      </div>
      <label className="flex items-center gap-2 text-sm">
        Monthly cap
        <input
          type="number"
          min={0}
          value={capInput}
          onChange={(e) => setCapInput(e.target.value)}
          className="w-28 rounded-md border border-border-strong px-2 py-1 text-right text-sm"
        />
      </label>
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
