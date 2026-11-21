"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import type { OutreachRow } from "./outreach-type";
import { OutreachReviewPanel } from "@/components/outreach/outreach-review-panel";
import { OutreachQueuePanel } from "./outreach-queue-panel";
import { PAGE_STEP, ShowMore } from "@/components/ui/show-more";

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
  const [shown, setShown] = useState(PAGE_STEP);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUSES)[number]>("PENDING_APPROVAL");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [error, setError] = useState<string | null>(null);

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
    setError(null);
    const res = await fetch(`/api/outreach/${id}/approve`, { method: "POST" });
    const data = await res.json();
    setBusyId(null);
    if (!res.ok) setError(data.error ?? "Could not approve/send.");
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

  async function regenerate(id: string) {
    setBusyId(id);
    setError(null);
    const res = await fetch(`/api/outreach/${id}/regenerate`, { method: "POST" });
    const data = await res.json();
    setBusyId(null);
    if (!res.ok) {
      setError(data.error ?? "Could not regenerate this draft.");
      return;
    }
    load();
  }

  function startEdit(o: OutreachRow) {
    setEditingId(o.id);
    setEditSubject(o.subject);
    setEditBody(o.body);
  }

  async function saveEdit(id: string) {
    setBusyId(id);
    setError(null);
    const res = await fetch(`/api/outreach/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject: editSubject, body: editBody }),
    });
    const data = await res.json();
    setBusyId(null);
    if (!res.ok) {
      setError(data.error ?? "Could not save the edit.");
      return;
    }
    setEditingId(null);
    load();
  }

  const filtered = statusFilter === "ALL" ? outreach : outreach.filter((o) => o.status === statusFilter);

  return (
    <div className="flex flex-col gap-6">
      <OutreachQueuePanel onGenerated={load} />

      {loading ? (
        <div className="text-sm text-muted">Loading...</div>
      ) : outreach.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
          No outreach drafted yet — generate one from the prioritized prospects above, or from a
          lead&apos;s detail page.
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex gap-2">
            {STATUSES.map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium border ${
                  statusFilter === s ? "border-accent text-accent bg-accent/10" : "border-border-strong text-muted"
                }`}
              >
                {s === "ALL" ? "All" : STATUS_LABELS[s]}
              </button>
            ))}
          </div>

          {error && <p className="text-xs text-danger">{error}</p>}

          <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
            <table className="w-full text-sm min-w-[900px]">
              <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
                <tr>
                  <th className="text-left font-medium px-4 py-3">Company</th>
                  <th className="text-left font-medium px-4 py-3">Contact</th>
                  <th className="text-left font-medium px-4 py-3">Subject</th>
                  <th className="text-left font-medium px-4 py-3">Angle</th>
                  <th className="text-left font-medium px-4 py-3">Status</th>
                  <th className="text-left font-medium px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, shown).map((o) => (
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
                      <td className="px-4 py-3 text-muted text-xs">
                        {o.angle ? o.angle.charAt(0) + o.angle.slice(1).toLowerCase() : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLES[o.status]}`}
                        >
                          {STATUS_LABELS[o.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right flex gap-2 justify-end flex-wrap">
                        <button
                          onClick={() => setExpanded(expanded === o.id ? null : o.id)}
                          className="text-xs text-accent"
                        >
                          {expanded === o.id ? "Hide" : "Review"}
                        </button>
                        {(o.status === "PENDING_APPROVAL" || o.status === "REJECTED") && (
                          <>
                            <button
                              onClick={() => startEdit(o)}
                              disabled={busyId === o.id}
                              className="text-xs text-muted disabled:opacity-60"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => regenerate(o.id)}
                              disabled={busyId === o.id}
                              className="text-xs text-muted disabled:opacity-60"
                            >
                              {busyId === o.id ? "..." : "Regenerate"}
                            </button>
                          </>
                        )}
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
                        <td colSpan={6} className="px-4 py-4">
                          {editingId === o.id ? (
                            <div className="flex flex-col gap-2 max-w-2xl">
                              <label className="text-xs text-muted flex flex-col gap-1">
                                Subject
                                <input
                                  value={editSubject}
                                  onChange={(e) => setEditSubject(e.target.value)}
                                  className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-accent"
                                />
                              </label>
                              <label className="text-xs text-muted flex flex-col gap-1">
                                Body
                                <textarea
                                  value={editBody}
                                  onChange={(e) => setEditBody(e.target.value)}
                                  rows={6}
                                  className="rounded-md border border-border-strong bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-accent"
                                />
                              </label>
                              <div className="flex gap-2 justify-end">
                                <button
                                  onClick={() => setEditingId(null)}
                                  className="rounded-md border border-border-strong px-3 py-1.5 text-xs text-muted"
                                >
                                  Cancel
                                </button>
                                <button
                                  onClick={() => saveEdit(o.id)}
                                  disabled={busyId === o.id}
                                  className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
                                >
                                  {busyId === o.id ? "Saving..." : "Save"}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <OutreachReviewPanel
                              data={{
                                subject: o.subject,
                                body: o.body,
                                angle: o.angle,
                                framework: o.framework,
                                subjectCandidates: o.subjectCandidates,
                                contact: o.contact,
                                strategy: o.strategy,
                                variants: o.variants,
                                qualityCheck: o.qualityCheck,
                              }}
                            />
                          )}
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
            <ShowMore total={filtered.length} shown={shown} onMore={() => setShown((n) => n + PAGE_STEP * 2)} />
          </div>
        </div>
      )}
    </div>
  );
}
