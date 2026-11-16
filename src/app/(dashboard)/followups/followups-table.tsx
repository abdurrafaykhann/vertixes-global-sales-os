"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface FollowUpRow {
  id: string;
  sequenceStep: number;
  dayOffset: number;
  scheduledFor: string;
  status: "SCHEDULED" | "SENT" | "STOPPED" | "FAILED";
  sentAt: string | null;
  stoppedReason: string | null;
  outreach: {
    leadId: string;
    company: { name: string };
    contact: { email: string | null } | null;
  };
}

const STATUS_STYLES: Record<string, string> = {
  SCHEDULED: "bg-accent/10 text-accent",
  SENT: "bg-success/10 text-success",
  STOPPED: "bg-surface text-muted",
  FAILED: "bg-danger/10 text-danger",
};

export function FollowUpsTable() {
  const [followUps, setFollowUps] = useState<FollowUpRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/followups");
    const data = await res.json();
    setFollowUps(data.followUps ?? []);
    setLoading(false);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    load();
  }, []);

  async function runDue() {
    setRunning(true);
    setRunResult(null);
    const res = await fetch("/api/followups/run", { method: "POST" });
    const data = await res.json();
    setRunning(false);
    if (res.ok) {
      setRunResult(`Processed ${data.processed}: ${data.sent} sent, ${data.stopped} stopped, ${data.failed} failed.`);
    }
    load();
  }

  async function stop(id: string) {
    const reason = window.prompt("Reason for stopping this follow-up?") ?? "Manually stopped.";
    await fetch(`/api/followups/${id}/stop`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    load();
  }

  if (loading) return <div className="text-sm text-muted">Loading...</div>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <button
          onClick={runDue}
          disabled={running}
          className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
        >
          {running ? "Running..." : "Run due follow-ups now"}
        </button>
        {runResult && <span className="text-xs text-muted">{runResult}</span>}
      </div>

      {followUps.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
          No follow-ups scheduled yet — they&apos;re created automatically when an Outreach message
          is sent.
        </div>
      ) : (
        <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
              <tr>
                <th className="text-left font-medium px-4 py-3">Company</th>
                <th className="text-left font-medium px-4 py-3">Step</th>
                <th className="text-left font-medium px-4 py-3">Scheduled for</th>
                <th className="text-left font-medium px-4 py-3">Status</th>
                <th className="text-left font-medium px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {followUps.map((f) => (
                <tr key={f.id} className="border-t border-border">
                  <td className="px-4 py-3">
                    <Link href={`/leads/${f.outreach.leadId}`} className="font-medium hover:text-accent">
                      {f.outreach.company.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-muted">
                    Day {f.dayOffset} (step {f.sequenceStep})
                  </td>
                  <td className="px-4 py-3 text-muted">{new Date(f.scheduledFor).toLocaleString()}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLES[f.status]}`}
                    >
                      {f.status}
                    </span>
                    {f.stoppedReason && <div className="text-xs text-muted mt-1">{f.stoppedReason}</div>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {f.status === "SCHEDULED" && (
                      <button onClick={() => stop(f.id)} className="text-xs text-danger">
                        Stop
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
