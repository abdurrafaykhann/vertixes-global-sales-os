"use client";

import { useCallback, useEffect, useState } from "react";

interface StatusResponse {
  row: { status: string; lastCheckedAt: string | null } | null;
  baseUrl: string | null;
  secretConfigured: boolean;
  callbackUrlPattern: string;
  webhooks: { path: string; label: string; status: "wired" | "app-ready"; description: string }[];
}

const STATUS_STYLES: Record<string, string> = {
  CONFIGURED: "bg-success/10 text-success",
  NOT_CONFIGURED: "bg-surface text-muted",
  ERROR: "bg-danger/10 text-danger",
};

export function N8nStatusPanel() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/n8n/status");
    const data = await res.json();
    setStatus(data);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  async function checkConnection() {
    setChecking(true);
    setCheckError(null);
    const res = await fetch("/api/n8n/check-connection", { method: "POST" });
    const data = await res.json();
    setChecking(false);
    if (!res.ok) {
      setCheckError(data.error ?? "Could not check the connection.");
      return;
    }
    if (data.error) setCheckError(data.error);
    load();
  }

  if (!status) return <div className="text-sm text-muted">Loading...</div>;

  const rowStatus = status.row?.status ?? "NOT_CONFIGURED";

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-sm font-semibold tracking-tight">Connection</h2>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS_STYLES[rowStatus]}`}>
            {rowStatus.replace("_", " ")}
          </span>
        </div>
        <p className="mb-3 break-words text-xs text-muted">
          {status.baseUrl ? (
            <>
              Base URL: <span className="font-mono">{status.baseUrl}</span>
            </>
          ) : (
            "N8N_BASE_URL is not set — configure it (and N8N_WEBHOOK_SECRET) to enable n8n-driven workflows. Everything works in-process without it."
          )}
        </p>
        <p className="text-xs text-muted mb-3">
          Webhook secret: {status.secretConfigured ? "configured" : "not set"}
        </p>
        {status.row?.lastCheckedAt && (
          <p className="text-xs text-muted mb-3">
            Last checked: {new Date(status.row.lastCheckedAt).toLocaleString()}
          </p>
        )}
        {checkError && <p className="text-xs text-danger mb-2">{checkError}</p>}
        <button
          onClick={checkConnection}
          disabled={checking}
          className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5 disabled:opacity-60"
        >
          {checking ? "Checking..." : "Check Connection"}
        </button>
      </div>

      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <h2 className="text-sm font-semibold tracking-tight mb-1">Workflow mapping</h2>
        <p className="mb-3 break-words text-xs text-muted">
          Each row is a webhook path the app calls at{" "}
          <span className="font-mono">{"{N8N_BASE_URL}"}/webhook/&lt;path&gt;</span>. n8n reports status back to{" "}
          <span className="font-mono">{status.callbackUrlPattern}</span>, signed with the same webhook secret.
        </p>
        <ul className="flex flex-col gap-3">
          {status.webhooks.map((w) => (
            <li key={w.path} className="border-t border-border pt-3 first:border-t-0 first:pt-0">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{w.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    w.status === "wired" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"
                  }`}
                >
                  {w.status === "wired" ? "Wired in n8n" : "App-ready — build in n8n to activate"}
                </span>
              </div>
              <p className="text-xs text-muted font-mono mt-1">/webhook/{w.path}</p>
              <p className="text-xs text-muted mt-1">{w.description}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
