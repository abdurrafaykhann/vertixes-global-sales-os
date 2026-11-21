"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import type { ConversationRow } from "./conversation-type";

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Active",
  ESCALATED: "Escalated",
  RESOLVED: "Resolved",
  UNSUBSCRIBED: "Unsubscribed",
};

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: "bg-accent/10 text-accent",
  ESCALATED: "bg-danger/10 text-danger",
  RESOLVED: "bg-success/10 text-success",
  UNSUBSCRIBED: "bg-surface text-muted",
};

const STATUSES = ["ALL", "ESCALATED", "ACTIVE", "RESOLVED", "UNSUBSCRIBED"] as const;

export function ConversationsTable() {
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUSES)[number]>("ESCALATED");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState<Record<string, string>>({});

  async function load() {
    const res = await fetch("/api/conversations");
    const data = await res.json();
    setConversations(data.conversations ?? []);
    setLoading(false);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    load();
  }, []);

  async function checkInbox() {
    setChecking(true);
    setCheckResult(null);
    const res = await fetch("/api/conversations/check-inbox", { method: "POST" });
    const data = await res.json();
    setChecking(false);
    if (res.ok) {
      setCheckResult(
        `Processed ${data.processed} of ${data.total} new message(s) — ${data.escalated} escalated, ${data.unmatched} unmatched.`,
      );
    } else {
      setCheckResult(data.error ?? "Could not check inbox.");
    }
    load();
  }

  async function sendResponse(messageId: string) {
    setBusyId(messageId);
    const res = await fetch(`/api/conversations/messages/${messageId}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: editBody[messageId] }),
    });
    const data = await res.json();
    setBusyId(null);
    if (!res.ok) {
      window.alert(data.error ?? "Could not send response.");
      return;
    }
    load();
  }

  async function dismissResponse(messageId: string) {
    const reason = window.prompt("Why dismiss this draft? (optional)");
    if (reason === null) return;
    setBusyId(messageId);
    const res = await fetch(`/api/conversations/messages/${messageId}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    setBusyId(null);
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      window.alert(data?.error ?? "Could not dismiss the draft.");
      return;
    }
    load();
  }

  async function resolve(id: string) {
    setBusyId(id);
    await fetch(`/api/conversations/${id}/resolve`, { method: "POST" });
    setBusyId(null);
    load();
  }

  const filtered =
    statusFilter === "ALL" ? conversations : conversations.filter((c) => c.status === statusFilter);

  if (loading) return <div className="text-sm text-muted">Loading...</div>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <button
          onClick={checkInbox}
          disabled={checking}
          className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
        >
          {checking ? "Checking..." : "Check inbox now"}
        </button>
        {checkResult && <span className="text-xs text-muted">{checkResult}</span>}
      </div>

      <div className="flex flex-wrap gap-2">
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

      {conversations.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
          No conversations yet — they start automatically when a reply is found by checking the
          inbox.
        </div>
      ) : (
        <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
              <tr>
                <th className="text-left font-medium px-4 py-3">Company</th>
                <th className="text-left font-medium px-4 py-3">Latest intent</th>
                <th className="text-left font-medium px-4 py-3">Status</th>
                <th className="text-left font-medium px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => {
                const latestInbound = [...c.messages].reverse().find((m) => m.direction === "INBOUND");
                return (
                  <Fragment key={c.id}>
                    <tr className="border-t border-border">
                      <td className="px-4 py-3">
                        <Link href={`/leads/${c.leadId}`} className="font-medium hover:text-accent">
                          {c.company.name}
                        </Link>
                        <div className="text-xs text-muted">
                          {[c.company.industry, c.company.location].filter(Boolean).join(" · ")}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {latestInbound?.intent ?? "—"}
                        {latestInbound?.confidence != null && ` (${latestInbound.confidence}%)`}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLES[c.status]}`}
                        >
                          {STATUS_LABELS[c.status]}
                        </span>
                        {c.escalationReason && (
                          <div className="text-xs text-danger mt-1 max-w-xs">{c.escalationReason}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right flex gap-2 justify-end">
                        <button
                          onClick={() => setExpanded(expanded === c.id ? null : c.id)}
                          className="text-xs text-accent"
                        >
                          {expanded === c.id ? "Hide" : "View"}
                        </button>
                        {c.status !== "RESOLVED" && c.status !== "UNSUBSCRIBED" && (
                          <button
                            onClick={() => resolve(c.id)}
                            disabled={busyId === c.id}
                            className="text-xs text-muted disabled:opacity-60"
                          >
                            Resolve
                          </button>
                        )}
                      </td>
                    </tr>
                    {expanded === c.id && (
                      <tr className="border-t border-border bg-surface/50">
                        <td colSpan={4} className="px-4 py-4">
                          <div className="flex flex-col gap-3">
                            {c.messages.map((m) => (
                              <div key={m.id} className="text-sm">
                                <div className="text-xs text-muted mb-1">
                                  {m.direction === "INBOUND" ? `From ${m.fromEmail ?? "unknown"}` : "Sent"} ·{" "}
                                  {new Date(m.createdAt).toLocaleString()}
                                  {m.sentiment && ` · ${m.sentiment.toLowerCase()}`}
                                </div>
                                <div className="whitespace-pre-wrap">{m.body}</div>
                                {m.recommendedResponse && (
                                  <div className="mt-2 rounded-md bg-background border border-border p-3">
                                    <div className="text-xs text-muted mb-1">Recommended response</div>
                                    <textarea
                                      value={editBody[m.id] ?? m.recommendedResponse}
                                      onChange={(e) =>
                                        setEditBody((v) => ({ ...v, [m.id]: e.target.value }))
                                      }
                                      rows={4}
                                      className="w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
                                    />
                                    <button
                                      onClick={() => sendResponse(m.id)}
                                      disabled={busyId === m.id}
                                      className="mt-2 rounded-md bg-success text-success-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
                                    >
                                      {busyId === m.id ? "Sending..." : "Approve & Send"}
                                    </button>
                                    <button
                                      onClick={() => dismissResponse(m.id)}
                                      disabled={busyId === m.id}
                                      className="mt-2 ml-2 rounded-md border border-border-strong text-xs font-medium px-3 py-1.5 text-muted disabled:opacity-60"
                                    >
                                      Dismiss draft
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
