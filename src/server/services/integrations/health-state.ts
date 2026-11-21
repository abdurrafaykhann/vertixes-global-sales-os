/**
 * The health of one integration as a small state machine, kept pure so it can be tested exhaustively.
 *
 *   UNCONFIGURED  nothing is set up, so there is nothing to be unhealthy (not an error).
 *   UNKNOWN       set up, but there is nothing to judge it by yet (e.g. an AI provider that has not been called).
 *   HEALTHY       the last check passed.
 *   DEGRADED      the last check failed, but fewer than DOWN_AFTER in a row: could be a blip.
 *   DOWN          DOWN_AFTER or more failures in a row.
 *
 * One success always returns to HEALTHY (a recovered service shouldn't stay red). A failure never hides
 * the last good time, so "last worked 2 days ago" stays visible. A check that is merely skipped (no
 * configuration) never counts as a failure.
 */
export type HealthStatus = "UNCONFIGURED" | "UNKNOWN" | "HEALTHY" | "DEGRADED" | "DOWN";

export const DOWN_AFTER = 3;

export interface HealthState {
  status: HealthStatus;
  consecutiveFailures: number;
  lastCheckedAt: Date | null;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  lastError: string | null;
  latencyMs: number | null;
}

export const INITIAL_HEALTH: HealthState = {
  status: "UNCONFIGURED",
  consecutiveFailures: 0,
  lastCheckedAt: null,
  lastSuccessAt: null,
  lastFailureAt: null,
  lastError: null,
  latencyMs: null,
};

export type CheckOutcome = { kind: "nodata" } | { kind: "ok"; latencyMs: number; at?: Date } | { kind: "fail"; error: string; latencyMs?: number; at?: Date } | { kind: "unconfigured" };

/** Error text is shown in the UI and stored, so it is trimmed and must never carry a secret. */
export function safeError(raw: string, secrets: (string | undefined)[] = []): string {
  let s = raw;
  for (const secret of secrets) if (secret && secret.length >= 6) s = s.split(secret).join("[redacted]");
  s = s.replace(/(bearer\s+)[a-z0-9._~+/=-]+/gi, "$1[redacted]").replace(/(api[_-]?key|token|password|secret)(["']?\s*[:=]\s*["']?)[^\s"',;]+/gi, "$1$2[redacted]");
  return s.length > 300 ? `${s.slice(0, 297)}...` : s;
}

export function nextHealth(prev: HealthState, outcome: CheckOutcome, now: Date): HealthState {
  if (outcome.kind === "unconfigured") {
    return { ...INITIAL_HEALTH, lastSuccessAt: prev.lastSuccessAt, lastFailureAt: prev.lastFailureAt, lastCheckedAt: now };
  }
  if (outcome.kind === "nodata") {
    return { ...prev, status: prev.status === "UNCONFIGURED" ? "UNKNOWN" : prev.status, lastCheckedAt: now };
  }
  // Evidence we have already counted (the same recorded AI call seen again on the next check) is not new
  // evidence: counting it again would turn one failed call into "down" just by waiting.
  if (outcome.at) {
    const seen = outcome.kind === "ok" ? prev.lastSuccessAt : prev.lastFailureAt;
    if (seen && outcome.at.getTime() <= seen.getTime()) return { ...prev, lastCheckedAt: now };
  }
  if (outcome.kind === "ok") {
    return { ...prev, status: "HEALTHY", consecutiveFailures: 0, lastCheckedAt: now, lastSuccessAt: outcome.at ?? now, lastError: null, latencyMs: outcome.latencyMs };
  }
  const failures = prev.status === "UNCONFIGURED" ? 1 : prev.consecutiveFailures + 1;
  return {
    ...prev,
    status: failures >= DOWN_AFTER ? "DOWN" : "DEGRADED",
    consecutiveFailures: failures,
    lastCheckedAt: now,
    lastFailureAt: outcome.at ?? now,
    lastError: outcome.error,
    latencyMs: outcome.latencyMs ?? prev.latencyMs,
  };
}

/** Rolls AI call history (newest first) into an outcome without spending any provider quota on a probe. */
export function outcomeFromRuns(runs: { status: string; error?: string | null; latencyMs?: number; createdAt?: Date }[]): CheckOutcome {
  if (runs.length === 0) return { kind: "nodata" };
  const latest = runs[0];
  if (latest.status === "SUCCESS") return { kind: "ok", latencyMs: latest.latencyMs ?? 0, at: latest.createdAt };
  return { kind: "fail", error: latest.error ?? "The most recent call failed.", at: latest.createdAt };
}
