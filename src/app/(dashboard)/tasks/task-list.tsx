"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";

export interface TaskRow {
  id: string;
  title: string;
  dueAt: string | null;
  doneAt: string | null;
  assigneeName: string | null;
  leadId: string | null;
  companyName: string | null;
  overdue: boolean;
}

/** A task list where ticking a box marks the task done (or open again). */
export function TaskList({ tasks }: { tasks: TaskRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(id: string, done: boolean) {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done }) });
      if (!res.ok) setError("Couldn't update that task. Try again.");
      else router.refresh();
    } catch {
      setError("Couldn't reach the server.");
    }
    setBusy(null);
  }

  return (
    <div>
      {error && (
        <p role="alert" className="px-5 py-2 text-[13px] text-danger">
          {error}
        </p>
      )}
      <ul className="divide-y divide-border">
        {tasks.map((t) => {
          return (
            <li key={t.id} className="flex items-center gap-3 px-5 py-3 text-sm">
              <input type="checkbox" aria-label={`Mark "${t.title}" ${t.doneAt ? "not done" : "done"}`} checked={Boolean(t.doneAt)} disabled={busy === t.id} onChange={(e) => toggle(t.id, e.target.checked)} />
              <div className="min-w-0 flex-1">
                <p className={t.doneAt ? "text-muted line-through" : "font-medium"}>{t.title}</p>
                <p className="text-xs text-muted">
                  {t.leadId ? (
                    <Link href={`/leads/${t.leadId}`} className="text-accent hover:underline">
                      {t.companyName ?? "Lead"}
                    </Link>
                  ) : (
                    "No lead"
                  )}
                  {` · ${t.assigneeName ?? "Unassigned"}`}
                  {t.dueAt ? ` · due ${new Date(t.dueAt).toLocaleDateString()}` : ""}
                </p>
              </div>
              {t.overdue && <Badge tone="danger">Overdue</Badge>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
