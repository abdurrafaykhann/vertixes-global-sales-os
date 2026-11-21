"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";

type Stage = "QUALIFYING" | "PROPOSAL" | "NEGOTIATION" | "WON" | "LOST";
export interface UserOption { id: string; name: string }

const STAGES: { value: Stage; label: string; tone: BadgeTone }[] = [
  { value: "QUALIFYING", label: "Qualifying", tone: "neutral" },
  { value: "PROPOSAL", label: "Proposal", tone: "info" },
  { value: "NEGOTIATION", label: "Negotiation", tone: "accent" },
  { value: "WON", label: "Won", tone: "success" },
  { value: "LOST", label: "Lost", tone: "danger" },
];

async function call(url: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.ok) return null;
    const json = await res.json().catch(() => null);
    return (Array.isArray(json?.problems) && json.problems[0]) || json?.error || `That didn't work (${res.status}).`;
  } catch {
    return "Couldn't reach the server. Check your connection and try again.";
  }
}

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<string | null>, after?: () => void) {
    setBusy(true);
    setError(null);
    const err = await fn();
    setBusy(false);
    if (err) setError(err);
    else {
      after?.();
      router.refresh();
    }
  }
  return { busy, error, run };
}

const Err = ({ msg }: { msg: string | null }) => (msg ? <p role="alert" className="text-[13px] text-danger">{msg}</p> : null);

// ─────────────────────────────────── owner ───────────────────────────────────

export function OwnerSelect({ leadId, ownerId, users }: { leadId: string; ownerId: string | null; users: UserOption[] }) {
  const { busy, error, run } = useAction();
  return (
    <div className="flex flex-col gap-1 px-5 py-3">
      <label className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium">Owner</span>
        <Select aria-label="Lead owner" value={ownerId ?? ""} disabled={busy} className="max-w-48" onChange={(e) => run(() => call(`/api/leads/${leadId}/owner`, "PUT", { ownerId: e.target.value || null }))}>
          <option value="">Unassigned</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </Select>
      </label>
      <Err msg={error} />
    </div>
  );
}

// ─────────────────────────────────── notes ───────────────────────────────────

export interface NoteItem { id: string; body: string; createdAt: string; authorName: string | null }

export function NotesPanel({ leadId, notes }: { leadId: string; notes: NoteItem[] }) {
  const { busy, error, run } = useAction();
  const [text, setText] = useState("");
  return (
    <Card>
      <CardHeader title="Notes" />
      <form
        className="flex flex-col gap-2 border-b border-border px-5 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => call(`/api/leads/${leadId}/notes`, "POST", { body: text }), () => setText(""));
        }}
      >
        <textarea aria-label="New note" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={5000} placeholder="What was said, or what you learned…" className="rounded-md border border-border-strong bg-surface-raised px-3 py-2 text-sm" />
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" variant="primary" disabled={busy || !text.trim()}>Add note</Button>
          <Err msg={error} />
        </div>
      </form>
      {notes.length === 0 ? (
        <EmptyState title="No notes yet" description="Notes stay with the lead and show who wrote them." />
      ) : (
        <ul className="divide-y divide-border">
          {notes.map((n) => (
            <li key={n.id} className="group flex items-start justify-between gap-3 px-5 py-3 text-sm">
              <div className="min-w-0">
                <p className="whitespace-pre-wrap">{n.body}</p>
                <p className="mt-1 text-xs text-muted">{n.authorName ?? "Someone"} · <time dateTime={n.createdAt}>{new Date(n.createdAt).toLocaleString()}</time></p>
              </div>
              <button type="button" aria-label="Delete note" className="text-muted hover:text-danger" onClick={() => window.confirm("Delete this note?") && run(() => call(`/api/notes/${n.id}`, "DELETE"))}>
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ─────────────────────────────────── tasks ───────────────────────────────────

export interface TaskItem { id: string; title: string; dueAt: string | null; doneAt: string | null; assigneeName: string | null; overdue: boolean }

export function TasksPanel({ leadId, tasks, users, meId }: { leadId: string; tasks: TaskItem[]; users: UserOption[]; meId: string }) {
  const { busy, error, run } = useAction();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [assignee, setAssignee] = useState(meId);
  return (
    <Card>
      <CardHeader title="Tasks" />
      <form
        className="flex flex-wrap items-end gap-2 border-b border-border px-5 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            () => call(`/api/leads/${leadId}/tasks`, "POST", { title, dueAt: due ? new Date(due + "T09:00:00").toISOString() : null, assigneeId: assignee || null }),
            () => { setTitle(""); setDue(""); },
          );
        }}
      >
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-[13px] text-muted">
          New task
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="e.g. Call after the demo" />
        </label>
        <label className="flex flex-col gap-1 text-[13px] text-muted">
          Due
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-[13px] text-muted">
          Assigned to
          <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </Select>
        </label>
        <Button type="submit" size="sm" variant="primary" disabled={busy || !title.trim()}>Add</Button>
        <Err msg={error} />
      </form>
      {tasks.length === 0 ? (
        <EmptyState title="No tasks" description="Add a task to remember the next step." />
      ) : (
        <ul className="divide-y divide-border">
          {tasks.map((t) => {
            return (
              <li key={t.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                <input type="checkbox" aria-label={`Mark "${t.title}" ${t.doneAt ? "not done" : "done"}`} checked={Boolean(t.doneAt)} disabled={busy} onChange={(e) => run(() => call(`/api/tasks/${t.id}`, "PATCH", { done: e.target.checked }))} />
                <div className="min-w-0 flex-1">
                  <p className={t.doneAt ? "text-muted line-through" : ""}>{t.title}</p>
                  <p className="text-xs text-muted">
                    {t.assigneeName ?? "Unassigned"}
                    {t.dueAt ? ` · due ${new Date(t.dueAt).toLocaleDateString()}` : ""}
                  </p>
                </div>
                {t.overdue && <Badge tone="danger">Overdue</Badge>}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ─────────────────────────────────── deals ───────────────────────────────────

export interface DealItem {
  id: string;
  name: string;
  valueText: string;
  stage: Stage;
  /** "Proposal 3d · Qualifying 1d" */
  timeline: string;
}

export function DealsPanel({ leadId, deals }: { leadId: string; deals: DealItem[] }) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  return (
    <Card>
      <CardHeader title="Deals" />
      <form
        className="flex flex-wrap items-end gap-2 border-b border-border px-5 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          const pounds = value.trim() === "" ? null : Math.round(Number(value) * 100);
          if (pounds !== null && (!Number.isFinite(pounds) || pounds < 0)) return;
          void run(() => call(`/api/leads/${leadId}/deals`, "POST", { name, valueMinor: pounds }), () => { setName(""); setValue(""); });
        }}
      >
        <label className="flex min-w-40 flex-1 flex-col gap-1 text-[13px] text-muted">
          Deal name
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder="e.g. Reminder automation" />
        </label>
        <label className="flex flex-col gap-1 text-[13px] text-muted">
          Value (£)
          <Input type="number" min={0} step="0.01" value={value} onChange={(e) => setValue(e.target.value)} className="w-28" />
        </label>
        <Button type="submit" size="sm" variant="primary" disabled={busy || !name.trim()}>Open deal</Button>
        <Err msg={error} />
      </form>
      {deals.length === 0 ? (
        <EmptyState title="No deals" description="Open a deal when there is something to win, and move it through the stages." />
      ) : (
        <ul className="divide-y divide-border">
          {deals.map((d) => (
            <li key={d.id} className="flex flex-col gap-1.5 px-5 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{d.name}</span>
                <span className="tabular-nums text-muted">{d.valueText}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select aria-label={`Stage of ${d.name}`} value={d.stage} disabled={busy} className="max-w-40" onChange={(e) => run(() => call(`/api/deals/${d.id}/stage`, "POST", { stage: e.target.value }))}>
                  {STAGES.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </Select>
                <Badge tone={STAGES.find((s) => s.value === d.stage)!.tone}>{STAGES.find((s) => s.value === d.stage)!.label}</Badge>
              </div>
              {d.timeline && <p className="text-xs text-muted">Time in stage: {d.timeline}</p>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
