"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface WindowValues {
  timezone: string;
  days: number[];
  startHour: number;
  endHour: number;
}

/** When follow-ups outside a campaign may go out. Campaigns have their own window. */
export function DefaultWindowForm({ initial }: { initial: WindowValues }) {
  const router = useRouter();
  const [v, setV] = useState<WindowValues>(initial);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  async function save() {
    setBusy(true);
    setSaved(false);
    setProblems([]);
    try {
      const res = await fetch("/api/outreach/default-window", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) });
      const json = await res.json().catch(() => null);
      if (!res.ok) setProblems(Array.isArray(json?.problems) && json.problems.length ? json.problems : [json?.error ?? "Couldn't save."]);
      else {
        setSaved(true);
        router.refresh();
      }
    } catch {
      setProblems(["Couldn't reach the server."]);
    }
    setBusy(false);
  }

  return (
    <form
      className="flex flex-col gap-4 px-5 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-[13px] text-muted sm:col-span-3">
          Time zone
          <Input value={v.timezone} onChange={(e) => setV({ ...v, timezone: e.target.value })} placeholder="e.g. Europe/London" required />
        </label>
        <label className="flex flex-col gap-1 text-[13px] text-muted">
          Opens at
          <Select value={v.startHour} onChange={(e) => setV({ ...v, startHour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>{`${String(h).padStart(2, "0")}:00`}</option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] text-muted">
          Closes at
          <Select value={v.endHour} onChange={(e) => setV({ ...v, endHour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => h + 1).map((h) => (
              <option key={h} value={h}>{`${String(h).padStart(2, "0")}:00`}</option>
            ))}
          </Select>
        </label>
      </div>
      <fieldset>
        <legend className="mb-1 text-[13px] text-muted">Days</legend>
        <div className="flex flex-wrap gap-3">
          {DAYS.map((d, i) => (
            <label key={d} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={v.days.includes(i)} onChange={(e) => setV({ ...v, days: e.target.checked ? [...v.days, i].sort() : v.days.filter((x) => x !== i) })} />
              {d}
            </label>
          ))}
        </div>
      </fieldset>
      {problems.length > 0 && (
        <ul role="alert" className="flex flex-col gap-1 text-[13px] text-danger">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save window"}
        </Button>
        {saved && (
          <span role="status" className="text-[13px] text-muted">
            Saved.
          </span>
        )}
      </div>
    </form>
  );
}
