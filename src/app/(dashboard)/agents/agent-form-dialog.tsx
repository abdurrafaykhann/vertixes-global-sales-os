"use client";

import { useState } from "react";
import type { AgentRow } from "./agent-type";

function toList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function slugify(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function AgentFormDialog({
  agent,
  onClose,
  onSaved,
}: {
  agent?: AgentRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(agent?.name ?? "");
  const [slug, setSlug] = useState(agent?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(agent));
  const [description, setDescription] = useState(agent?.description ?? "");
  const [category, setCategory] = useState(agent?.category ?? "");
  const [capabilities, setCapabilities] = useState(agent?.capabilities.join(", ") ?? "");
  const [problemsSolved, setProblemsSolved] = useState(agent?.problemsSolved.join(", ") ?? "");
  const [industries, setIndustries] = useState(agent?.industries.join(", ") ?? "");
  const [integrations, setIntegrations] = useState(agent?.integrations.join(", ") ?? "");
  const [setupPrice, setSetupPrice] = useState(agent?.setupPrice?.toString() ?? "");
  const [monthlyPrice, setMonthlyPrice] = useState(agent?.monthlyPrice?.toString() ?? "");
  const [estImplementationDays, setEstImplementationDays] = useState(
    agent?.estImplementationDays?.toString() ?? "",
  );
  const [status, setStatus] = useState(agent?.status ?? "DRAFT");
  const [demoUrl, setDemoUrl] = useState(agent?.demoUrl ?? "");
  const [documentationUrl, setDocumentationUrl] = useState(agent?.documentationUrl ?? "");
  const [n8nWorkflowId, setN8nWorkflowId] = useState(agent?.n8nWorkflowId ?? "");
  const [tags, setTags] = useState(agent?.tags.join(", ") ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const payload = {
      name,
      slug,
      description,
      category,
      capabilities: toList(capabilities),
      problemsSolved: toList(problemsSolved),
      industries: toList(industries),
      integrations: toList(integrations),
      estImplementationDays: estImplementationDays ? Number(estImplementationDays) : undefined,
      setupPrice: setupPrice ? Number(setupPrice) : undefined,
      monthlyPrice: monthlyPrice ? Number(monthlyPrice) : undefined,
      status,
      demoUrl: demoUrl || undefined,
      documentationUrl: documentationUrl || undefined,
      n8nWorkflowId: n8nWorkflowId || undefined,
      tags: toList(tags),
    };

    const res = await fetch(agent ? `/api/agents/${agent.id}` : "/api/agents", {
      method: agent ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    setSaving(false);

    if (!res.ok) {
      setError("Could not save agent. Check the fields (slug must be unique) and try again.");
      return;
    }

    onSaved();
  }

  return (
    <div className="fixed inset-0 z-20 bg-black/40 flex items-center justify-center p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg border border-border bg-surface-raised p-6 flex flex-col gap-3"
      >
        <h2 className="text-lg font-semibold">{agent ? "Edit agent" : "Add agent"}</h2>

        <div className="grid grid-cols-2 gap-3">
          <input
            required
            placeholder="Name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!slugTouched) setSlug(slugify(e.target.value));
            }}
            className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
          <input
            required
            placeholder="slug-like-this"
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value);
              setSlugTouched(true);
            }}
            className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm font-mono outline-none focus:ring-2 focus:ring-accent"
          />
        </div>

        <textarea
          required
          placeholder="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />

        <div className="grid grid-cols-2 gap-3">
          <input
            required
            placeholder="Category (e.g. Customer Support)"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm"
          >
            <option value="DRAFT">Draft</option>
            <option value="ACTIVE">Active</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </div>

        <input
          placeholder="Capabilities (comma-separated)"
          value={capabilities}
          onChange={(e) => setCapabilities(e.target.value)}
          className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <input
          placeholder="Problems solved (comma-separated)"
          value={problemsSolved}
          onChange={(e) => setProblemsSolved(e.target.value)}
          className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <input
          placeholder="Industries (comma-separated)"
          value={industries}
          onChange={(e) => setIndustries(e.target.value)}
          className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <input
          placeholder="Integrations (comma-separated)"
          value={integrations}
          onChange={(e) => setIntegrations(e.target.value)}
          className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <input
          placeholder="Tags (comma-separated)"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />

        <div className="grid grid-cols-3 gap-3">
          <input
            type="number"
            placeholder="Setup price ($)"
            value={setupPrice}
            onChange={(e) => setSetupPrice(e.target.value)}
            className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
          <input
            type="number"
            placeholder="Monthly price ($)"
            value={monthlyPrice}
            onChange={(e) => setMonthlyPrice(e.target.value)}
            className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
          <input
            type="number"
            placeholder="Est. implementation (days)"
            value={estImplementationDays}
            onChange={(e) => setEstImplementationDays(e.target.value)}
            className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <input
            placeholder="Demo URL"
            value={demoUrl}
            onChange={(e) => setDemoUrl(e.target.value)}
            className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
          <input
            placeholder="Documentation URL"
            value={documentationUrl}
            onChange={(e) => setDocumentationUrl(e.target.value)}
            className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
        <input
          placeholder="n8n workflow ID (optional — connected in Phase 9)"
          value={n8nWorkflowId}
          onChange={(e) => setN8nWorkflowId(e.target.value)}
          className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm font-mono outline-none focus:ring-2 focus:ring-accent"
        />

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex gap-2 justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border-strong px-4 py-2 text-sm text-muted"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-4 py-2 disabled:opacity-60"
          >
            {saving ? "Saving..." : agent ? "Save changes" : "Create agent"}
          </button>
        </div>
      </form>
    </div>
  );
}
