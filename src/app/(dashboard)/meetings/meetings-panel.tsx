"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface MeetingRow {
  id: string;
  source: "CAL_COM" | "MANUAL";
  status: "SCHEDULED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
  title: string;
  scheduledFor: string | null;
  attendeeEmail: string | null;
  attendeeName: string | null;
  notes: string | null;
  createdAt: string;
  company: { id: string; name: string } | null;
  lead: { id: string } | null;
}

interface LeadOption {
  id: string;
  company: { name: string };
}

const STATUS_STYLES: Record<string, string> = {
  SCHEDULED: "bg-warning/10 text-warning",
  COMPLETED: "bg-success/10 text-success",
  CANCELLED: "bg-danger/10 text-danger",
  NO_SHOW: "bg-surface text-muted",
};

export function MeetingsPanel() {
  const [meetings, setMeetings] = useState<MeetingRow[]>([]);
  const [calBookingUrl, setCalBookingUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [logging, setLogging] = useState(false);
  const [leadQuery, setLeadQuery] = useState("");
  const [leadOptions, setLeadOptions] = useState<LeadOption[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [title, setTitle] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/meetings");
    const data = await res.json();
    setMeetings(data.meetings ?? []);
    setCalBookingUrl(data.calBookingUrl ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  useEffect(() => {
    if (!leadQuery) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing options is the point of this effect when the query is emptied
      setLeadOptions([]);
      return;
    }
    const params = new URLSearchParams({ search: leadQuery });
    fetch(`/api/leads?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => setLeadOptions((data.leads ?? []).slice(0, 8)));
  }, [leadQuery]);

  async function submitManualMeeting() {
    if (!selectedLeadId || !title.trim()) return;
    setLogging(true);
    setError(null);
    const res = await fetch("/api/meetings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        leadId: selectedLeadId,
        title,
        scheduledFor: scheduledFor || undefined,
        notes: notes || undefined,
      }),
    });
    const data = await res.json();
    setLogging(false);
    if (!res.ok) {
      setError(data.error ?? "Could not log meeting.");
      return;
    }
    setSelectedLeadId("");
    setLeadQuery("");
    setTitle("");
    setScheduledFor("");
    setNotes("");
    load();
  }

  async function setStatus(id: string, status: MeetingRow["status"]) {
    await fetch(`/api/meetings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    load();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <h2 className="text-sm font-semibold tracking-tight mb-1">Book a meeting</h2>
        {calBookingUrl ? (
          <>
            <p className="text-xs text-muted mb-3">
              Real Cal.com scheduling link — share it with a prospect, or open it to book directly.
            </p>
            <a
              href={calBookingUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-block rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5"
            >
              Open Cal.com booking page
            </a>
            <p className="text-xs text-muted mt-3">
              Bookings made through this link sync here automatically once the Cal.com webhook (Settings →
              Webhooks, pointed at <span className="font-mono">/api/integrations/cal/webhook</span>, secret
              matching <span className="font-mono">CAL_COM_WEBHOOK_SECRET</span>) is configured — until then, log
              meetings manually below.
            </p>
          </>
        ) : (
          <p className="text-xs text-muted">
            No <span className="font-mono">CAL_COM_BOOKING_URL</span> configured — add it in Settings/env to show a
            real booking link here.
          </p>
        )}
      </div>

      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <h2 className="text-sm font-semibold tracking-tight mb-3">Log a meeting manually</h2>
        {error && <p className="text-xs text-danger mb-2">{error}</p>}
        <div className="flex flex-wrap gap-2 items-start">
          <div className="relative">
            <input
              value={selectedLeadId ? leadQuery : leadQuery}
              onChange={(e) => {
                setLeadQuery(e.target.value);
                setSelectedLeadId("");
              }}
              placeholder="Search lead / company..."
              className="w-56 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
            />
            {leadQuery && !selectedLeadId && leadOptions.length > 0 && (
              <div className="absolute z-10 mt-1 w-56 rounded-md border border-border bg-background shadow-lg max-h-48 overflow-y-auto">
                {leadOptions.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => {
                      setSelectedLeadId(l.id);
                      setLeadQuery(l.company.name);
                    }}
                    className="block w-full text-left px-3 py-1.5 text-sm hover:bg-surface"
                  >
                    {l.company.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Meeting title"
            className="w-48 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
          <input
            type="datetime-local"
            value={scheduledFor}
            onChange={(e) => setScheduledFor(e.target.value)}
            className="rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (optional)"
            className="w-48 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
          <button
            onClick={submitManualMeeting}
            disabled={logging || !selectedLeadId || !title.trim()}
            className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-3 py-1.5 disabled:opacity-60"
          >
            {logging ? "Logging..." : "Log meeting"}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-muted">Loading...</div>
      ) : meetings.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
          No meetings yet — booked ones will appear here once the Cal.com webhook is wired up, or log one manually
          above.
        </div>
      ) : (
        <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
              <tr>
                <th className="text-left font-medium px-4 py-3">Company</th>
                <th className="text-left font-medium px-4 py-3">Title</th>
                <th className="text-left font-medium px-4 py-3">When</th>
                <th className="text-left font-medium px-4 py-3">Source</th>
                <th className="text-left font-medium px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {meetings.map((m) => (
                <tr key={m.id} className="border-t border-border hover:bg-surface/60">
                  <td className="px-4 py-3">
                    {m.lead ? (
                      <Link href={`/leads/${m.lead.id}`} className="font-medium hover:text-accent">
                        {m.company?.name ?? "—"}
                      </Link>
                    ) : (
                      <span className="text-muted">{m.attendeeEmail ?? "Unmatched"}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">{m.title}</td>
                  <td className="px-4 py-3 text-muted text-xs">
                    {m.scheduledFor ? new Date(m.scheduledFor).toLocaleString() : "—"}
                  </td>
                  <td className="px-4 py-3 text-muted text-xs">{m.source === "CAL_COM" ? "Cal.com" : "Manual"}</td>
                  <td className="px-4 py-3">
                    <select
                      value={m.status}
                      onChange={(e) => setStatus(m.id, e.target.value as MeetingRow["status"])}
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium border-0 ${STATUS_STYLES[m.status]}`}
                    >
                      <option value="SCHEDULED">Scheduled</option>
                      <option value="COMPLETED">Completed</option>
                      <option value="CANCELLED">Cancelled</option>
                      <option value="NO_SHOW">No-show</option>
                    </select>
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
