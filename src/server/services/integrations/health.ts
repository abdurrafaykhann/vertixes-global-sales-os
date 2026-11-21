import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import { db } from "@/server/db";
import { decryptSecret } from "@/server/services/crypto";
import { INITIAL_HEALTH, nextHealth, outcomeFromRuns, safeError, type CheckOutcome, type HealthState, type HealthStatus } from "./health-state";

/**
 * Real health checks for the things the app depends on, persisted so the page shows history instead of a
 * single guess. Nothing here spends provider quota or sends mail:
 *   - database:  SELECT 1
 *   - AI:        judged from the app's own recorded calls (AiRun), not from a paid probe
 *   - SMTP:      the SMTP handshake and login (nodemailer `verify`), no message sent
 *   - IMAP:      connect and log in read-only, then log out
 *   - n8n:       an HTTP request to the configured base URL
 * Anything that can't be probed honestly (e.g. an inbound webhook we only receive) is not given a made-up
 * status: it shows as unconfigured or unknown.
 */
export interface HealthTarget {
  key: string;
  kind: "database" | "ai" | "smtp" | "imap" | "n8n";
  label: string;
  /** Secrets that must never appear in a stored error message. */
  secrets: (string | undefined)[];
  probe: () => Promise<CheckOutcome>;
}

export interface HealthRow extends HealthState {
  key: string;
  kind: string;
  label: string;
}

const TIMEOUT_MS = 8000;

async function timed(fn: () => Promise<void>): Promise<CheckOutcome> {
  const started = Date.now();
  await fn();
  return { kind: "ok", latencyMs: Date.now() - started };
}

export async function buildTargets(): Promise<HealthTarget[]> {
  const targets: HealthTarget[] = [
    { key: "database", kind: "database", label: "Database", secrets: [process.env.DATABASE_URL], probe: () => timed(async () => void (await db.$queryRaw`SELECT 1`)) },
  ];

  // AI providers that have actually been called in the last 7 days, judged by their newest call.
  const since = new Date(Date.now() - 7 * 86_400_000);
  const providers = await db.aiRun.findMany({ where: { createdAt: { gte: since } }, distinct: ["provider"], select: { provider: true } });
  for (const { provider } of providers) {
    targets.push({
      key: `ai:${provider}`, kind: "ai", label: `AI provider: ${provider}`, secrets: [],
      probe: async () => {
        const runs = await db.aiRun.findMany({ where: { provider, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 5, select: { status: true, error: true, latencyMs: true, createdAt: true } });
        return outcomeFromRuns(runs);
      },
    });
  }

  for (const a of await db.emailAccount.findMany({ where: { isActive: true }, orderBy: { createdAt: "asc" } })) {
    const smtpPassword = decryptOr(a.smtpPasswordEnc);
    const imapPassword = a.imapPasswordEnc ? decryptOr(a.imapPasswordEnc) : smtpPassword;
    targets.push({
      key: `smtp:${a.id}`, kind: "smtp", label: `Sending (SMTP): ${a.label}`, secrets: [smtpPassword],
      probe: () => timed(async () => {
        if (!smtpPassword) throw new Error("The stored password could not be decrypted (check VAULT_* keys / AUTH_SECRET).");
        const t = nodemailer.createTransport({ host: a.smtpHost, port: a.smtpPort, secure: a.smtpPort === 465, auth: { user: a.smtpUser, pass: smtpPassword }, connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS });
        try { await t.verify(); } finally { t.close(); }
      }),
    });
    if (a.imapHost || a.imapUser || a.imapPasswordEnc) {
      targets.push({
        key: `imap:${a.id}`, kind: "imap", label: `Inbox (IMAP): ${a.label}`, secrets: [imapPassword],
        probe: () => timed(async () => {
          if (!imapPassword) throw new Error("The stored password could not be decrypted (check VAULT_* keys / AUTH_SECRET).");
          const client = new ImapFlow({ host: a.imapHost || a.smtpHost, port: 993, secure: true, auth: { user: a.imapUser || a.smtpUser, pass: imapPassword }, logger: false, socketTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, connectionTimeout: TIMEOUT_MS });
          client.on("error", () => undefined);
          await client.connect();
          await client.logout();
        }),
      });
    }
  }

  targets.push({
    key: "n8n", kind: "n8n", label: "n8n", secrets: [process.env.N8N_WEBHOOK_SECRET],
    probe: async () => {
      const base = process.env.N8N_BASE_URL;
      if (!base) return { kind: "unconfigured" };
      return timed(async () => {
        const res = await fetch(base, { method: "GET", signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (res.status >= 500) throw new Error(`n8n responded ${res.status}`);
      });
    },
  });
  return targets;
}

function decryptOr(payload: string): string | undefined {
  try { return decryptSecret(payload); } catch { return undefined; }
}

function fromRow(r: { status: string; consecutiveFailures: number; lastCheckedAt: Date | null; lastSuccessAt: Date | null; lastFailureAt: Date | null; lastError: string | null; latencyMs: number | null }): HealthState {
  return { status: r.status as HealthStatus, consecutiveFailures: r.consecutiveFailures, lastCheckedAt: r.lastCheckedAt, lastSuccessAt: r.lastSuccessAt, lastFailureAt: r.lastFailureAt, lastError: r.lastError, latencyMs: r.latencyMs };
}

/** Runs every probe (each can fail alone), folds the result into its stored state, and returns the rows. */
export async function runHealthChecks(opts: { targets?: HealthTarget[]; now?: () => Date } = {}): Promise<HealthRow[]> {
  const now = opts.now ?? (() => new Date());
  const targets = opts.targets ?? (await buildTargets());
  const out: HealthRow[] = [];
  for (const t of targets) {
    let outcome: CheckOutcome;
    try {
      outcome = await t.probe();
    } catch (err) {
      outcome = { kind: "fail", error: safeError(err instanceof Error ? err.message : String(err), t.secrets) };
    }
    const prevRow = await db.integrationHealth.findUnique({ where: { key: t.key } });
    const next = nextHealth(prevRow ? fromRow(prevRow) : INITIAL_HEALTH, outcome, now());
    const data = { kind: t.kind, label: t.label, ...next };
    await db.integrationHealth.upsert({ where: { key: t.key }, create: { key: t.key, ...data }, update: data });
    out.push({ key: t.key, kind: t.kind, label: t.label, ...next });
  }
  return out;
}

export async function listHealth(): Promise<HealthRow[]> {
  const rows = await db.integrationHealth.findMany({ orderBy: [{ kind: "asc" }, { label: "asc" }] });
  return rows.map((r) => ({ key: r.key, kind: r.kind, label: r.label, ...fromRow(r) }));
}
