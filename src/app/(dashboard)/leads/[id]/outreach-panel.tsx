"use client";

import { useCallback, useEffect, useState } from "react";
import { OutreachReviewPanel } from "@/components/outreach/outreach-review-panel";
import type { OutreachQualityCheckData, OutreachStrategyData, OutreachVariantData } from "@/components/outreach/outreach-review-types";
import { Skeleton } from "@/components/ui/skeleton";

interface FollowUpRow {
  id: string;
  sequenceStep: number;
  dayOffset: number;
  scheduledFor: string;
  status: "SCHEDULED" | "SENT" | "STOPPED" | "FAILED";
}

interface OutreachRow {
  id: string;
  status: "DRAFTING" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "SENT" | "FAILED";
  subject: string;
  body: string;
  citedFacts: string[];
  angle: "OPPORTUNITY" | "PROBLEM" | "INSIGHT" | null;
  framework: string | null;
  subjectCandidates: string[] | null;
  rejectionReason: string | null;
  failedReason: string | null;
  sentAt: string | null;
  followUps: FollowUpRow[];
  contact: { name: string; email: string | null; jobTitle: string | null } | null;
  strategy: OutreachStrategyData | null;
  variants: OutreachVariantData[];
  qualityCheck: OutreachQualityCheckData | null;
}

interface OpportunityRow {
  id: string;
  totalScore: number;
  tier: string;
}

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

export function OutreachPanel({ leadId }: { leadId: string }) {
  const [opportunity, setOpportunity] = useState<OpportunityRow | null | undefined>(undefined);
  const [outreach, setOutreach] = useState<OutreachRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/outreach/lead/${leadId}`);
    const data = await res.json();
    setOpportunity(data.opportunity ?? null);
    setOutreach(data.outreach ?? null);
  }, [leadId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  async function draft() {
    if (!opportunity) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/outreach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ opportunityId: opportunity.id }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not generate outreach draft.");
      return;
    }
    load();
  }

  async function regenerate() {
    if (!outreach) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/outreach/${outreach.id}/regenerate`, { method: "POST" });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not regenerate draft.");
      return;
    }
    load();
  }

  function startEdit() {
    if (!outreach) return;
    setEditSubject(outreach.subject);
    setEditBody(outreach.body);
    setEditing(true);
  }

  async function saveEdit() {
    if (!outreach) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/outreach/${outreach.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject: editSubject, body: editBody }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not save edit.");
      return;
    }
    setEditing(false);
    load();
  }

  async function reject() {
    if (!outreach || !rejectReason.trim()) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/outreach/${outreach.id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: rejectReason }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not reject draft.");
      return;
    }
    setRejecting(false);
    setRejectReason("");
    load();
  }

  async function approveAndSend() {
    if (!outreach) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/outreach/${outreach.id}/approve`, { method: "POST" });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not approve/send.");
      load(); // may have moved to APPROVED even though blocked — refresh either way
      return;
    }
    load();
  }

  if (opportunity === undefined) {
    return <div role="status" aria-label="Loading"><Skeleton className="h-24" /></div>;
  }

  if (!opportunity) {
    return (
      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <h2 className="text-sm font-semibold tracking-tight mb-1">Outreach</h2>
        <p className="text-sm text-muted">
          No opportunity scored yet — run Research above first, then an Outreach draft can be
          generated here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-sm font-semibold tracking-tight">Outreach</h2>
          {outreach && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLES[outreach.status]}`}
            >
              {STATUS_LABELS[outreach.status]}
            </span>
          )}
        </div>
        <p className="text-xs text-muted mb-3">
          Grounded in this lead&apos;s research — every draft must cite a real fact and passes a
          banned-phrase filter before it can reach approval.
        </p>

        {error && <p className="text-xs text-danger mb-2">{error}</p>}

        {!outreach && (
          <button
            onClick={draft}
            disabled={busy}
            className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
          >
            {busy ? "Drafting..." : "Draft Outreach"}
          </button>
        )}

        {outreach && (
          <>
            <div className="mb-3">
              <OutreachReviewPanel
                data={{
                  subject: outreach.subject,
                  body: outreach.body,
                  angle: outreach.angle,
                  framework: outreach.framework,
                  subjectCandidates: outreach.subjectCandidates,
                  contact: outreach.contact,
                  strategy: outreach.strategy,
                  variants: outreach.variants,
                  qualityCheck: outreach.qualityCheck,
                }}
              />
            </div>

            {outreach.rejectionReason && (
              <p className="text-xs text-danger mb-2">Rejected: {outreach.rejectionReason}</p>
            )}
            {outreach.failedReason && (
              <p className="text-xs text-danger mb-2">Send failed: {outreach.failedReason}</p>
            )}

            {(outreach.status === "PENDING_APPROVAL" || outreach.status === "REJECTED") && (
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={startEdit}
                  disabled={busy}
                  className="rounded-md border border-border-strong px-3 py-1.5 text-xs disabled:opacity-60"
                >
                  Edit
                </button>
                <button
                  onClick={regenerate}
                  disabled={busy}
                  className="rounded-md border border-border-strong px-3 py-1.5 text-xs disabled:opacity-60"
                >
                  {busy ? "Working..." : "Regenerate"}
                </button>
                {outreach.status === "PENDING_APPROVAL" && (
                  <>
                    <button
                      onClick={() => setRejecting(true)}
                      disabled={busy}
                      className="rounded-md border border-danger/40 text-danger px-3 py-1.5 text-xs disabled:opacity-60"
                    >
                      Reject
                    </button>
                    <button
                      onClick={approveAndSend}
                      disabled={busy}
                      className="rounded-md bg-success text-success-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
                    >
                      {busy ? "Sending..." : "Approve & Send"}
                    </button>
                  </>
                )}
              </div>
            )}

            {outreach.status === "APPROVED" && (
              <button
                onClick={approveAndSend}
                disabled={busy}
                className="rounded-md bg-success text-success-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
              >
                {busy ? "Sending..." : "Retry Send"}
              </button>
            )}

            {outreach.status === "SENT" && outreach.sentAt && (
              <p className="text-xs text-muted">Sent {new Date(outreach.sentAt).toLocaleString()}</p>
            )}

            {outreach.followUps.length > 0 && (
              <div className="mt-3 pt-3 border-t border-border">
                <p className="text-xs text-muted mb-1.5">Follow-ups</p>
                <ul className="flex flex-col gap-1">
                  {outreach.followUps.map((f) => (
                    <li key={f.id} className="text-xs text-muted flex justify-between">
                      <span>
                        Day {f.dayOffset} (step {f.sequenceStep})
                      </span>
                      <span>
                        {f.status} — {new Date(f.scheduledFor).toLocaleDateString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>

      {rejecting && (
        <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
          <h3 className="text-sm font-semibold tracking-tight">Reject draft</h3>
          <textarea
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Why is this draft being rejected?"
            rows={2}
            className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => setRejecting(false)}
              className="rounded-md border border-border-strong px-3 py-1.5 text-xs text-muted"
            >
              Cancel
            </button>
            <button
              onClick={reject}
              disabled={busy || !rejectReason.trim()}
              className="rounded-md bg-danger text-danger-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
            >
              {busy ? "Rejecting..." : "Reject"}
            </button>
          </div>
        </div>
      )}

      {editing && (
        <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
          <h3 className="text-sm font-semibold tracking-tight">Edit draft</h3>
          <label className="text-xs text-muted flex flex-col gap-1">
            Subject
            <input
              value={editSubject}
              onChange={(e) => setEditSubject(e.target.value)}
              className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          <label className="text-xs text-muted flex flex-col gap-1">
            Body
            <textarea
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              rows={6}
              className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => setEditing(false)}
              className="rounded-md border border-border-strong px-3 py-1.5 text-xs text-muted"
            >
              Cancel
            </button>
            <button
              onClick={saveEdit}
              disabled={busy}
              className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
            >
              {busy ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
