"use client";

import { useEffect, useState } from "react";

interface Weights {
  businessFit: number;
  problemSeverity: number;
  solutionFit: number;
  budgetPotential: number;
  evidenceConfidence: number;
  contactability: number;
}

interface Tiers {
  medium: number;
  high: number;
  veryHigh: number;
}

const WEIGHT_LABELS: { key: keyof Weights; label: string }[] = [
  { key: "businessFit", label: "Business Fit" },
  { key: "problemSeverity", label: "Problem Severity" },
  { key: "solutionFit", label: "Solution Fit" },
  { key: "budgetPotential", label: "Budget Potential" },
  { key: "evidenceConfidence", label: "Evidence Confidence" },
  { key: "contactability", label: "Contactability" },
];

export function OpportunityScoringControls() {
  const [weights, setWeights] = useState<Weights | null>(null);
  const [tiers, setTiers] = useState<Tiers | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/settings/opportunity-scoring")
      .then((res) => res.json())
      .then((data) => {
        setWeights(data.weights);
        setTiers(data.tiers);
      });
  }, []);

  if (!weights || !tiers) {
    return <div className="text-sm text-muted">Loading...</div>;
  }

  const weightSum = Object.values(weights).reduce((a, b) => a + b, 0);

  async function save() {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/settings/opportunity-scoring", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ weights, tiers }),
    });
    if (!res.ok) {
      const body = await res.json();
      setError(body.error?.formErrors?.[0] ?? "Weights must sum to 100 and tiers must be increasing.");
    }
    setSaving(false);
  }

  return (
    <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-4">
      <div>
        <div className="text-sm font-medium">Opportunity scoring weights</div>
        <p className="text-sm text-muted mt-1">
          Weights must sum to 100. Changing these only affects opportunities scored after the
          change — past scores stay comparable to the weights that produced them.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {WEIGHT_LABELS.map(({ key, label }) => (
          <label key={key} className="flex items-center justify-between gap-2 text-sm">
            {label}
            <input
              type="number"
              min={0}
              max={100}
              value={weights[key]}
              onChange={(e) => setWeights({ ...weights, [key]: Number(e.target.value) })}
              className="w-16 rounded-md border border-border-strong px-2 py-1 text-right text-sm"
            />
          </label>
        ))}
      </div>
      <div className={`text-xs ${weightSum === 100 ? "text-muted" : "text-danger"}`}>
        Sum: {weightSum}
        {weightSum !== 100 ? " (must equal 100)" : ""}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          Medium ≥
          <input
            type="number"
            min={0}
            max={100}
            value={tiers.medium}
            onChange={(e) => setTiers({ ...tiers, medium: Number(e.target.value) })}
            className="w-16 rounded-md border border-border-strong px-2 py-1 text-right text-sm"
          />
        </label>
        <label className="flex items-center gap-2">
          High ≥
          <input
            type="number"
            min={0}
            max={100}
            value={tiers.high}
            onChange={(e) => setTiers({ ...tiers, high: Number(e.target.value) })}
            className="w-16 rounded-md border border-border-strong px-2 py-1 text-right text-sm"
          />
        </label>
        <label className="flex items-center gap-2">
          Very High ≥
          <input
            type="number"
            min={0}
            max={100}
            value={tiers.veryHigh}
            onChange={(e) => setTiers({ ...tiers, veryHigh: Number(e.target.value) })}
            className="w-16 rounded-md border border-border-strong px-2 py-1 text-right text-sm"
          />
        </label>
      </div>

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
