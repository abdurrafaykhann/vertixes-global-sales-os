"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import type { OutreachRow } from "./outreach-type";

const STATUS_LABELS: Record<string, string> = {
  DRAFTING: "Drafting...",
  PENDING_APPROVAL: "Pending approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  SENT: "Sent",
  FAILED: "Failed to send",
};

const STATUS_STYLES: Record<string, string> = {
  DRAFTING: "bg-warning/10 text-warning",
  PENDING_APPROVAL: "bg-warning/10 text-warning",
  APPROVED: "bg-accent/10 text-accent",
  REJECTED: "bg-danger/10 text-danger",
  SENT: "bg-success/10 text-success",
  FAILED: "bg-danger/10 text-danger",
};

const STATUSES = ["ALL", "PENDING_APPROVAL", "APPROVED", "SENT", "REJECTED", "FAILED"] as const;

export function OutreachTable() {
  const [outreach, setOutreach] = useState<OutreachRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUSES)[number]>("PENDING_APPROVAL");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/outreach");
    const data = await res.json();
    setOutreach(data.outreach ?? []);
    setLoading(false);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    load();
  }, []);

  async function approve(id: string) {
    setBusyId(id);
    await fetch(`/api/outreach/${id}/approve`, { method: "POST" });
    setBusyId(null);
    load();
  }

  async function reject(id: string) {
    const reason = window.prompt("Reason for rejecting this draft?");
    if (!reason) return;
    setBusyId(id);
    await fetch(`/api/outreach/${id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    setBusyId(null);
    load();
  }

  const filtered = statusFilter === "ALL" ? outreach : outreach.filter((o) => o.status === statusFilter);

  if (loading) return <div className="text-sm text-muted">Loading...</div>;

  if (outreach.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
        No outreach drafted yet — draft one from a lead&apos;s detail page once it has a scored
        Opportunity.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        {STATUSES.map((s) => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium border ${
              statusFilter === s ? "border-accent text-accent bg-accent/10" : "border-border text-muted"
            }`}
          >
            {s === "ALL" ? "All" : STATUS_LABELS[s]}
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-border overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left font-medium px-4 py-3">Company</th>
              <th className="text-left font-medium px-4 py-3">Contact</th>
              <th className="text-left font-medium px-4 py-3">Subject</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
              <th className="text-left font-medium px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((o) => (
              <Fragment key={o.id}>
                <tr className="border-t border-border">
                  <td className="px-4 py-3">
                    <Link href={`/leads/${o.leadId}`} className="font-medium hover:text-accent">
                      {o.company.name}
                    </Link>
                    <div className="text-xs text-muted">
                      {[o.company.industry, o.company.location].filter(Boolean).join(" · ")}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted">
                    {o.contact ? o.contact.email ?? o.contact.name : "—"}
                  </td>
                  <td className="px-4 py-3 text-muted max-w-xs truncate">{o.subject}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLES[o.status]}`}
                    >
                      {STATUS_LABELS[o.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right flex gap-2 justify-end">
                    <button
                      onClick={() => setExpanded(expanded === o.id ? null : o.id)}
                      className="text-xs text-accent"
                    >
                      {expanded === o.id ? "Hide" : "View"}
                    </button>
                    {o.status === "PENDING_APPROVAL" && (
                      <>
                        <button
                          onClick={() => reject(o.id)}
                          disabled={busyId === o.id}
                          className="text-xs text-danger disabled:opacity-60"
                        >
                          Reject
                        </button>
                        <button
                          onClick={() => approve(o.id)}
                          disabled={busyId === o.id}
                          className="text-xs text-success font-medium disabled:opacity-60"
                        >
                          {busyId === o.id ? "..." : "Approve & Send"}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
                {expanded === o.id && (
                  <tr className="border-t border-border bg-surface/50">
                    <td colSpan={5} className="px-4 py-4">
                      <div className="text-sm whitespace-pre-wrap">{o.body}</div>
                      {o.rejectionReason && (
                        <p className="text-xs text-danger mt-2">Rejected: {o.rejectionReason}</p>
                      )}
                      {o.failedReason && (
                        <p className="text-xs text-danger mt-2">Send failed: {o.failedReason}</p>
                      )}
                      {o.followUps.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-border text-xs text-muted">
                          Follow-ups:{" "}
                          {o.followUps
                            .map((f) => `Day ${f.dayOffset} (${f.status.toLowerCase()})`)
                            .join(", ")}
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
