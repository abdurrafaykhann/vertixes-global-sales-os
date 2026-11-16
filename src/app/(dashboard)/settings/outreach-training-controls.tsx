"use client";

import { useEffect, useState } from "react";

interface TrainingConfig {
  toneNotes: string;
  signOff: string;
  wordCountMin: number;
  wordCountMax: number;
  extraBannedPhrases: string[];
  customInstructions: string;
}

export function OutreachTrainingControls() {
  const [config, setConfig] = useState<TrainingConfig | null>(null);
  const [bannedInput, setBannedInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch("/api/settings/outreach-training")
      .then((res) => res.json())
      .then((data: TrainingConfig) => {
        setConfig(data);
        setBannedInput(data.extraBannedPhrases.join(", "));
      });
  }, []);

  if (!config) return null;

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    const extraBannedPhrases = bannedInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const res = await fetch("/api/settings/outreach-training", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...config, extraBannedPhrases }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error?.formErrors?.[0] ?? data.error ?? "Could not save — check the values.");
      return;
    }
    setConfig(data);
    setSaved(true);
  }

  return (
    <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
      <div>
        <div className="text-sm font-medium">Train the outreach agent</div>
        <p className="text-sm text-muted mt-1">
          Adjust tone, length, sign-off, and banned phrases for generated emails — no code changes needed.
          Never-fabricate/evidence rules always stay in force underneath this.
        </p>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        Tone
        <textarea
          value={config.toneNotes}
          onChange={(e) => setConfig((c) => (c ? { ...c, toneNotes: e.target.value } : c))}
          rows={2}
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="flex items-center gap-2 text-sm">
          Min words
          <input
            type="number"
            min={20}
            value={config.wordCountMin}
            onChange={(e) => setConfig((c) => (c ? { ...c, wordCountMin: Number(e.target.value) } : c))}
            className="w-20 rounded-md border border-border-strong px-2 py-1 text-right text-sm"
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          Max words
          <input
            type="number"
            min={20}
            value={config.wordCountMax}
            onChange={(e) => setConfig((c) => (c ? { ...c, wordCountMax: Number(e.target.value) } : c))}
            className="w-20 rounded-md border border-border-strong px-2 py-1 text-right text-sm"
          />
        </label>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        Sign-off (exact format used at the end of every email)
        <textarea
          value={config.signOff}
          onChange={(e) => setConfig((c) => (c ? { ...c, signOff: e.target.value } : c))}
          rows={3}
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm font-mono outline-none focus:ring-2 focus:ring-accent"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        Extra banned phrases (comma-separated)
        <input
          value={bannedInput}
          onChange={(e) => setBannedInput(e.target.value)}
          placeholder="e.g. game changer, synergy"
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        Additional instructions (freeform — appended to every generation prompt)
        <textarea
          value={config.customInstructions}
          onChange={(e) => setConfig((c) => (c ? { ...c, customInstructions: e.target.value } : c))}
          rows={3}
          placeholder="e.g. Never mention pricing. Always ask a question in the first line."
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
      </label>

      {error && <div className="text-xs text-danger">{error}</div>}
      {saved && !error && <div className="text-xs text-success">Saved — used on the next generated draft.</div>}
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
