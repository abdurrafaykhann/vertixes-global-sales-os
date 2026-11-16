"use client";

import { useCallback, useEffect, useState } from "react";

interface EmailAccountRow {
  id: string;
  label: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpFrom: string | null;
  imapHost: string | null;
  imapUser: string | null;
  dailySendLimit: number;
  sentToday: number;
  remaining: number;
  isDefault: boolean;
  isActive: boolean;
}

const emptyForm = {
  label: "",
  smtpHost: "",
  smtpPort: "587",
  smtpUser: "",
  smtpPassword: "",
  smtpFrom: "",
  imapHost: "",
  imapUser: "",
  imapPassword: "",
  dailySendLimit: "50",
};

export function EmailAccountsControls() {
  const [accounts, setAccounts] = useState<EmailAccountRow[] | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/email-accounts");
    const data = await res.json();
    setAccounts(data.accounts ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  async function addAccount() {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/settings/email-accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: form.label,
        smtpHost: form.smtpHost,
        smtpPort: Number(form.smtpPort) || undefined,
        smtpUser: form.smtpUser,
        smtpPassword: form.smtpPassword,
        smtpFrom: form.smtpFrom || undefined,
        imapHost: form.imapHost || undefined,
        imapUser: form.imapUser || undefined,
        imapPassword: form.imapPassword || undefined,
        dailySendLimit: Number(form.dailySendLimit) || undefined,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error?.formErrors?.[0] ?? data.error ?? "Could not add this inbox.");
      return;
    }
    setForm(emptyForm);
    setShowForm(false);
    load();
  }

  async function toggleActive(account: EmailAccountRow) {
    await fetch(`/api/settings/email-accounts/${account.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !account.isActive }),
    });
    load();
  }

  async function setLimit(account: EmailAccountRow, limit: number) {
    await fetch(`/api/settings/email-accounts/${account.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dailySendLimit: limit }),
    });
    load();
  }

  async function makeDefault(account: EmailAccountRow) {
    await fetch(`/api/settings/email-accounts/${account.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isDefault: true }),
    });
    load();
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this inbox? Outreach already sent from it keeps its history.")) return;
    await fetch(`/api/settings/email-accounts/${id}`, { method: "DELETE" });
    load();
  }

  if (!accounts) return null;

  return (
    <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
      <div>
        <div className="text-sm font-medium">Sending inboxes</div>
        <p className="text-sm text-muted mt-1">
          {accounts.length === 0
            ? "No extra inboxes added — sending still uses the single SMTP_HOST/IMAP_HOST mailbox from your environment variables."
            : "Outreach picks whichever active inbox below still has capacity for the day, default first. The single env-var mailbox is no longer used while any inbox is listed here."}
        </p>
      </div>

      {accounts.length > 0 && (
        <div className="flex flex-col gap-2">
          {accounts.map((a) => (
            <div key={a.id} className="rounded-md border border-border p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium flex items-center gap-2">
                  {a.label}
                  {a.isDefault && (
                    <span className="rounded-full bg-accent/10 text-accent text-[10px] px-2 py-0.5">Default</span>
                  )}
                  {!a.isActive && (
                    <span className="rounded-full bg-surface text-muted text-[10px] px-2 py-0.5">Paused</span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs">
                  {!a.isDefault && (
                    <button onClick={() => makeDefault(a)} className="text-accent">
                      Make default
                    </button>
                  )}
                  <button onClick={() => toggleActive(a)} className="text-muted">
                    {a.isActive ? "Pause" : "Resume"}
                  </button>
                  <button onClick={() => remove(a.id)} className="text-danger">
                    Remove
                  </button>
                </div>
              </div>
              <div className="text-xs text-muted">
                {a.smtpUser} via {a.smtpHost}:{a.smtpPort}
              </div>
              <div className="flex items-center gap-2 text-xs">
                Sent today: <span className="font-medium text-foreground">{a.sentToday}</span> /
                <input
                  type="number"
                  min={1}
                  defaultValue={a.dailySendLimit}
                  onBlur={(e) => {
                    const n = Number(e.target.value);
                    if (n > 0 && n !== a.dailySendLimit) setLimit(a, n);
                  }}
                  className="w-16 rounded-md border border-border-strong px-2 py-0.5 text-right"
                />
                <span className="text-muted">per day</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <div className="text-xs text-danger">{error}</div>}

      {showForm ? (
        <div className="rounded-md border border-border p-3 flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <input
              placeholder="Label (e.g. Sales inbox)"
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              className="rounded-md border border-border-strong px-2 py-1.5 text-sm col-span-2"
            />
            <input
              placeholder="SMTP host (e.g. smtp.gmail.com)"
              value={form.smtpHost}
              onChange={(e) => setForm((f) => ({ ...f, smtpHost: e.target.value }))}
              className="rounded-md border border-border-strong px-2 py-1.5 text-sm"
            />
            <input
              placeholder="SMTP port"
              value={form.smtpPort}
              onChange={(e) => setForm((f) => ({ ...f, smtpPort: e.target.value }))}
              className="rounded-md border border-border-strong px-2 py-1.5 text-sm"
            />
            <input
              placeholder="SMTP username / email"
              value={form.smtpUser}
              onChange={(e) => setForm((f) => ({ ...f, smtpUser: e.target.value }))}
              className="rounded-md border border-border-strong px-2 py-1.5 text-sm"
            />
            <input
              type="password"
              placeholder="SMTP password"
              value={form.smtpPassword}
              onChange={(e) => setForm((f) => ({ ...f, smtpPassword: e.target.value }))}
              className="rounded-md border border-border-strong px-2 py-1.5 text-sm"
            />
            <input
              placeholder="From address (optional)"
              value={form.smtpFrom}
              onChange={(e) => setForm((f) => ({ ...f, smtpFrom: e.target.value }))}
              className="rounded-md border border-border-strong px-2 py-1.5 text-sm col-span-2"
            />
            <input
              placeholder="IMAP host (optional, falls back to SMTP)"
              value={form.imapHost}
              onChange={(e) => setForm((f) => ({ ...f, imapHost: e.target.value }))}
              className="rounded-md border border-border-strong px-2 py-1.5 text-sm"
            />
            <input
              placeholder="IMAP username (optional)"
              value={form.imapUser}
              onChange={(e) => setForm((f) => ({ ...f, imapUser: e.target.value }))}
              className="rounded-md border border-border-strong px-2 py-1.5 text-sm"
            />
            <input
              type="password"
              placeholder="IMAP password (optional)"
              value={form.imapPassword}
              onChange={(e) => setForm((f) => ({ ...f, imapPassword: e.target.value }))}
              className="rounded-md border border-border-strong px-2 py-1.5 text-sm"
            />
            <input
              placeholder="Daily send limit"
              value={form.dailySendLimit}
              onChange={(e) => setForm((f) => ({ ...f, dailySendLimit: e.target.value }))}
              className="rounded-md border border-border-strong px-2 py-1.5 text-sm"
            />
          </div>
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => {
                setShowForm(false);
                setError(null);
              }}
              className="rounded-md border border-border-strong px-3 py-1.5 text-xs text-muted"
            >
              Cancel
            </button>
            <button
              onClick={addAccount}
              disabled={saving || !form.label || !form.smtpHost || !form.smtpUser || !form.smtpPassword}
              className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
            >
              {saving ? "Adding..." : "Add inbox"}
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setShowForm(true)}
          className="self-start rounded-md border border-border-strong px-3 py-1.5 text-sm text-muted"
        >
          Add inbox
        </button>
      )}
    </div>
  );
}
