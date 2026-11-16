"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

interface MatchRow {
  id: string;
  companyName: string;
  status: string;
}

type Action = "research" | "qualify" | "delete" | "auto_pipeline";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  fileName?: string;
  action?: Action | null;
  matches?: MatchRow[];
  confirmState?: "pending" | "running" | "job" | "done" | "cancelled";
  outcome?: string;
  isError?: boolean;
  batchId?: string;
  jobId?: string;
  jobProgress?: { processed: number; total: number; succeeded: number; failed: number; etaSeconds: number | null };
}

const ACTION_LABELS: Record<Action, string> = {
  research: "Research",
  qualify: "Qualify",
  delete: "Delete",
  auto_pipeline: "Full pipeline (qualify → research → draft outreach)",
};

function formatEta(seconds: number | null): string {
  if (seconds == null) return "estimating...";
  if (seconds <= 0) return "almost done";
  if (seconds < 60) return `~${seconds}s remaining`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `~${minutes} min remaining`;
  const hours = (minutes / 60).toFixed(1);
  return `~${hours} hr remaining`;
}

let idCounter = 0;
function nextId() {
  idCounter += 1;
  return `m${idCounter}`;
}

export function AssistantChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: nextId(),
      role: "assistant",
      text:
        "Tell me what you want to do — e.g. \"research all leads with no website\" or \"delete every lost lead from the fitness industry\" — and I'll show you exactly which leads match before touching anything. Or attach a CSV and I'll qualify, research, and draft outreach for every lead in it automatically.",
    },
  ]);
  const [input, setInput] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const intervalsRef = useRef<Set<ReturnType<typeof setInterval>>>(new Set());

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const intervals = intervalsRef.current;
    return () => {
      intervals.forEach((i) => clearInterval(i));
      intervals.clear();
    };
  }, []);

  function pushMessage(msg: Omit<ChatMessage, "id">) {
    const withId = { ...msg, id: nextId() };
    setMessages((prev) => [...prev, withId]);
    return withId.id;
  }

  function updateMessage(id: string, patch: Partial<ChatMessage>) {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }

  async function pollBatch(id: string) {
    const started = Date.now();
    const interval = setInterval(async () => {
      if (Date.now() - started > 5 * 60 * 1000) {
        clearInterval(interval);
        intervalsRef.current.delete(interval);
        return;
      }
      const res = await fetch(`/api/leads/import/${id}`);
      if (!res.ok) return;
      const data = await res.json();
      if (["COMPLETED", "FAILED", "CANCELLED"].includes(data.batch.status)) {
        clearInterval(interval);
        intervalsRef.current.delete(interval);
        if (data.batch.status === "COMPLETED") {
          pushMessage({
            role: "assistant",
            text: `Import finished — ${data.batch.importedCount} imported, ${data.batch.updatedCount} updated, ${data.batch.duplicateCount} duplicates skipped, ${data.batch.invalidCount} invalid. I'm now running qualify → research → draft outreach for each imported lead, one at a time, entirely on the server — it keeps going even if you close this tab. Every draft will land in Outreach as Pending Approval — nothing sends automatically. Track progress on the Jobs page.`,
          });
        } else {
          pushMessage({
            role: "assistant",
            text: `The import batch ended with status ${data.batch.status}${data.batch.errorMessage ? `: ${data.batch.errorMessage}` : "."}`,
            isError: true,
          });
        }
      }
    }, 1500);
    intervalsRef.current.add(interval);
  }

  async function sendText() {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    pushMessage({ role: "user", text });
    setBusy(true);

    const res = await fetch("/api/assistant/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction: text }),
    });
    const data = await res.json();
    setBusy(false);

    if (!res.ok) {
      pushMessage({ role: "assistant", text: data.error ?? "Something went wrong understanding that.", isError: true });
      return;
    }

    pushMessage({
      role: "assistant",
      text: data.reply,
      action: data.action,
      matches: data.matches ?? [],
      confirmState: data.action && data.matches?.length > 0 ? "pending" : undefined,
    });
  }

  async function sendFile() {
    if (!file || busy) return;
    const f = file;
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    pushMessage({ role: "user", text: input.trim() || "(uploaded a CSV file)", fileName: f.name });
    setInput("");
    setBusy(true);

    const form = new FormData();
    form.append("file", f);
    const res = await fetch("/api/assistant/upload", { method: "POST", body: form });
    const data = await res.json();
    setBusy(false);

    if (!res.ok) {
      pushMessage({ role: "assistant", text: data.error ?? "Could not process this file.", isError: true });
      return;
    }

    pushMessage({
      role: "assistant",
      text: `Got it — importing ${data.totalRows} row(s) from "${f.name}" now (auto-detected: ${data.mappedFields.join(", ")}). Once the import finishes I'll automatically qualify, research, and draft outreach for every lead it created.`,
      batchId: data.batch.id,
    });
    pollBatch(data.batch.id);
  }

  function submit() {
    if (file) sendFile();
    else sendText();
  }

  function pollJob(msgId: string, jobId: string) {
    const interval = setInterval(async () => {
      const res = await fetch(`/api/jobs/${jobId}`);
      if (!res.ok) return;
      const data = await res.json();
      const job = data.job;
      if (!job) return;

      updateMessage(msgId, {
        jobProgress: {
          processed: job.processedCount,
          total: job.totalCount,
          succeeded: job.succeededCount,
          failed: job.failedCount,
          etaSeconds: job.etaSeconds,
        },
      });

      if (job.status === "COMPLETED" || job.status === "FAILED") {
        clearInterval(interval);
        intervalsRef.current.delete(interval);
        const results: { companyName: string; ok: boolean; error: string | null }[] = job.results ?? [];
        const failedDetail = results.filter((r) => !r.ok).map((r) => `${r.companyName}: ${r.error}`);
        updateMessage(msgId, {
          confirmState: "done",
          outcome: `Done — ${job.succeededCount} of ${job.totalCount} lead(s) succeeded${job.failedCount > 0 ? `, ${job.failedCount} failed` : ""}.${failedDetail.length > 0 ? `\n${failedDetail.slice(0, 10).join("\n")}` : ""}`,
          isError: job.succeededCount === 0 && job.totalCount > 0,
        });
      }
    }, 4000);
    intervalsRef.current.add(interval);
  }

  async function confirmAction(msgId: string, action: Action, matches: MatchRow[]) {
    updateMessage(msgId, { confirmState: "running" });
    const res = await fetch("/api/command/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, leadIds: matches.map((m) => m.id) }),
    });
    const data = await res.json();
    if (!res.ok) {
      updateMessage(msgId, { confirmState: "pending", outcome: data.error ?? "Failed to run." });
      return;
    }

    if (data.kind === "job") {
      updateMessage(msgId, {
        confirmState: "job",
        jobId: data.jobId,
        jobProgress: { processed: 0, total: data.total, succeeded: 0, failed: 0, etaSeconds: null },
      });
      pollJob(msgId, data.jobId);
      return;
    }

    updateMessage(msgId, {
      confirmState: "done",
      outcome: `${ACTION_LABELS[action]} finished on ${data.succeeded} of ${data.total} lead(s)${data.failed > 0 ? ` — ${data.failed} failed` : ""}.`,
      isError: data.succeeded === 0 && data.total > 0,
    });
  }

  function cancelAction(msgId: string) {
    updateMessage(msgId, { confirmState: "cancelled" });
  }

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] max-w-3xl mx-auto p-6 gap-4">
      <div>
        <h1 className="text-xl font-semibold">AI Assistant</h1>
        <p className="text-sm text-muted mt-1">
          Type an instruction or attach a CSV. It only ever runs actions this app already exposes elsewhere
          (Research, Qualify, Delete, or the full pipeline), always shows you the exact lead list first, and
          never sends an email without your approval in{" "}
          <Link href="/outreach" className="text-accent hover:underline">
            Outreach
          </Link>
          .
        </p>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-4">
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                m.role === "user"
                  ? "bg-accent text-accent-foreground"
                  : m.isError
                    ? "bg-danger/10 text-danger"
                    : "bg-surface text-foreground"
              }`}
            >
              {m.fileName && (
                <p className="text-xs opacity-80 mb-1">📎 {m.fileName}</p>
              )}
              <p className="whitespace-pre-wrap">{m.text}</p>

              {m.matches && m.matches.length > 0 && (
                <ul className="mt-2 max-h-32 overflow-y-auto text-xs opacity-80 border-t border-border/50 pt-2">
                  {m.matches.map((match) => (
                    <li key={match.id}>
                      {match.companyName} · {match.status}
                    </li>
                  ))}
                </ul>
              )}

              {m.confirmState === "pending" && m.action && m.matches && (
                <div className="mt-2 flex gap-2">
                  <button
                    onClick={() => confirmAction(m.id, m.action!, m.matches!)}
                    className="rounded-md bg-success text-success-foreground text-xs font-medium px-3 py-1.5"
                  >
                    Confirm {ACTION_LABELS[m.action]}
                  </button>
                  <button
                    onClick={() => cancelAction(m.id)}
                    className="rounded-md border border-border-strong text-xs font-medium px-3 py-1.5"
                  >
                    Cancel
                  </button>
                </div>
              )}
              {m.confirmState === "running" && <p className="mt-2 text-xs opacity-70">Starting...</p>}
              {m.confirmState === "cancelled" && <p className="mt-2 text-xs opacity-70">Cancelled.</p>}
              {m.confirmState === "job" && m.jobProgress && (
                <div className="mt-2">
                  <div className="w-full h-1.5 rounded-full bg-border overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{
                        width: `${m.jobProgress.total > 0 ? Math.round((m.jobProgress.processed / m.jobProgress.total) * 100) : 0}%`,
                      }}
                    />
                  </div>
                  <p className="mt-1 text-xs opacity-70">
                    {m.jobProgress.processed} of {m.jobProgress.total} done · {formatEta(m.jobProgress.etaSeconds)}
                    {" · "}
                    runs on the server — safe to close this tab or your laptop, it keeps going. Check{" "}
                    <Link href="/jobs" className="text-accent hover:underline">
                      Jobs
                    </Link>{" "}
                    any time.
                  </p>
                </div>
              )}
              {m.confirmState === "done" && m.outcome && (
                <p className={`mt-2 text-xs whitespace-pre-wrap ${m.isError ? "text-danger" : "text-success"}`}>
                  {m.outcome}
                </p>
              )}
              {m.confirmState === "pending" && m.outcome && (
                <p className="mt-2 text-xs text-danger">{m.outcome}</p>
              )}
            </div>
          </div>
        ))}
        {busy && <p className="text-xs text-muted">Thinking...</p>}
      </div>

      {file && (
        <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs">
          <span>📎 {file.name}</span>
          <button onClick={() => { setFile(null); if (fileInputRef.current) fileInputRef.current.value = ""; }} className="text-muted hover:text-foreground">
            Remove
          </button>
        </div>
      )}

      <div className="flex gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          title="Attach a CSV"
          className="rounded-md border border-border-strong px-3 py-2 text-sm disabled:opacity-60"
        >
          📎
        </button>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder={file ? "Optional note about this file..." : 'e.g. "qualify and research all new leads"'}
          disabled={busy}
          className="flex-1 rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
        />
        <button
          onClick={submit}
          disabled={busy || (!input.trim() && !file)}
          className="rounded-md bg-accent text-accent-foreground text-sm font-medium px-4 py-2 disabled:opacity-60"
        >
          Send
        </button>
      </div>
    </div>
  );
}
