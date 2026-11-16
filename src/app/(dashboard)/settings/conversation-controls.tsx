"use client";

import { useEffect, useState } from "react";

interface ConversationConfig {
  escalationConfidenceThreshold: number;
  legalKeywords: string[];
}

export function ConversationControls() {
  const [config, setConfig] = useState<ConversationConfig | null>(null);
  const [thresholdInput, setThresholdInput] = useState("");
  const [keywordsInput, setKeywordsInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/settings/conversations")
      .then((res) => res.json())
      .then((data: ConversationConfig) => {
        setConfig(data);
        setThresholdInput(String(data.escalationConfidenceThreshold));
        setKeywordsInput(data.legalKeywords.join(", "));
      });
  }, []);

  if (!config) return null;

  async function save() {
    setSaving(true);
    setError(null);
    const legalKeywords = keywordsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const res = await fetch("/api/settings/conversations", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        escalationConfidenceThreshold: Number(thresholdInput),
        legalKeywords,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error?.formErrors?.[0] ?? "Could not save.");
      return;
    }
    setConfig(data);
  }

  return (
    <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
      <div>
        <div className="text-sm font-medium">Conversation escalation rules</div>
        <p className="text-sm text-muted mt-1">
          A recommended reply is never auto-sent — it always needs approval. These rules control
          which replies get flagged as Escalated (needing the most careful attention) versus
          routine.
        </p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        Escalate below confidence
        <input
          type="number"
          min={0}
          max={100}
          value={thresholdInput}
          onChange={(e) => setThresholdInput(e.target.value)}
          className="w-20 rounded-md border border-border-strong px-2 py-1 text-right text-sm"
        />
        %
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Legal-topic keywords (comma-separated)
        <input
          value={keywordsInput}
          onChange={(e) => setKeywordsInput(e.target.value)}
          className="rounded-md border border-border-strong px-2 py-1 text-sm"
        />
      </label>
      <p className="text-xs text-muted">
        Pricing questions (intent: PRICE) always escalate, regardless of confidence.
      </p>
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
