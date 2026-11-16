"use client";

import { useState } from "react";

export function CampaignForm({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [location, setLocation] = useState("");
  const [companySizeRange, setCompanySizeRange] = useState("");
  const [opportunityFocus, setOpportunityFocus] = useState("");
  const [targetLeadCount, setTargetLeadCount] = useState(50);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);

    const res = await fetch("/api/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        industry,
        location,
        companySizeRange,
        opportunityFocus,
        targetLeadCount,
      }),
    });

    const data = await res.json();
    setSaving(false);

    if (!res.ok) {
      setNotice("Could not create campaign. Check the fields and try again.");
      return;
    }

    if (data.discoveryError) {
      setNotice(data.discoveryError);
    } else if (data.discoveryStarted) {
      setNotice("Campaign created — discovery started, leads will appear here as they're found.");
    } else {
      setNotice(`Campaign created — ${data.discoveredCount} leads discovered.`);
    }

    setName("");
    setIndustry("");
    setLocation("");
    setCompanySizeRange("");
    setOpportunityFocus("");
    setTargetLeadCount(50);
    onCreated();
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-lg border border-border bg-surface-raised p-5 flex flex-col gap-3 max-w-lg"
    >
      <h2 className="text-sm font-semibold tracking-tight">New campaign</h2>

      <input
        required
        placeholder="Campaign name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
      />
      <div className="grid grid-cols-2 gap-3">
        <input
          required
          placeholder="Industry (e.g. Construction)"
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <input
          required
          placeholder="Location (e.g. Dubai, UAE)"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <input
          placeholder="Company size (e.g. 10-100)"
          value={companySizeRange}
          onChange={(e) => setCompanySizeRange(e.target.value)}
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <input
          placeholder="Opportunity focus (e.g. AI Automation)"
          value={opportunityFocus}
          onChange={(e) => setOpportunityFocus(e.target.value)}
          className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
      </div>
      <label className="flex items-center gap-2 text-sm text-muted">
        Target lead count
        <input
          type="number"
          min={0}
          value={targetLeadCount}
          onChange={(e) => setTargetLeadCount(Number(e.target.value))}
          className="w-24 rounded-md border border-border-strong bg-surface px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
      </label>

      {notice && <p className="text-xs text-muted">{notice}</p>}

      <button
        type="submit"
        disabled={saving}
        className="self-start rounded-md bg-accent text-accent-foreground text-sm font-medium px-4 py-2 disabled:opacity-60"
      >
        {saving ? "Creating..." : "Create campaign"}
      </button>
    </form>
  );
}
