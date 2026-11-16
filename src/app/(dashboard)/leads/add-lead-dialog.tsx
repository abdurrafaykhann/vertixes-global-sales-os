"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}

/** Popover form. The parent must be `relative`; the panel anchors under its right edge. */
export function AddLeadDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [location, setLocation] = useState("");
  const [website, setWebsite] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const res = await fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        company: { name, industry, location, website, technologies: [], source: "Manual entry" },
      }),
    });

    setSaving(false);

    if (!res.ok) {
      setError("Could not create lead. Check the fields and try again.");
      return;
    }

    setName("");
    setIndustry("");
    setLocation("");
    setWebsite("");
    setOpen(false);
    onCreated();
  }

  if (!open) {
    return (
      <Button variant="primary" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" aria-hidden />
        Add lead
      </Button>
    );
  }

  return (
    <>
      <Button variant="primary" aria-expanded onClick={() => setOpen(false)}>
        <Plus className="h-4 w-4" aria-hidden />
        Add lead
      </Button>
      <form
        onSubmit={submit}
        aria-label="Add lead manually"
        className="absolute right-0 top-full z-20 mt-2 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-lg border border-border bg-surface-raised p-4 shadow-lg"
      >
        <div className="text-sm font-semibold tracking-tight">Add lead manually</div>
        <Field label="Company name">
          <Input required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Industry">
          <Input value={industry} onChange={(e) => setIndustry(e.target.value)} />
        </Field>
        <Field label="Location">
          <Input value={location} onChange={(e) => setLocation(e.target.value)} />
        </Field>
        <Field label="Website (optional)">
          <Input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="example.com" />
        </Field>
        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Adding…" : "Add lead"}
          </Button>
        </div>
      </form>
    </>
  );
}
