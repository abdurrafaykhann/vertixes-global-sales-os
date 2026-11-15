import { db } from "@/server/db";
import type { AICompletionInput, AICompletionResult, AIProvider } from "@/server/providers/ai-provider";

/**
 * AI run telemetry (audit F-14). Every provider ATTEMPT is recorded — so when Groq's
 * free quota is exhausted and the call falls through to Cerebras, both the failure and
 * the success are visible. Previously token usage was returned by every provider and
 * then dropped, and quota exhaustion was only discovered when a batch failed.
 *
 * Recording never affects the AI call: failures to record are logged and swallowed.
 */

const MAX_ERROR_LENGTH = 500;

interface RecordInput {
  task: string;
  provider: string;
  model: string | null;
  status: "SUCCESS" | "FAILED";
  promptTokens: number | null;
  completionTokens: number | null;
  latencyMs: number;
  error: string | null;
}

async function recordRun(run: RecordInput): Promise<void> {
  try {
    await db.aiRun.create({
      data: { ...run, error: run.error ? run.error.slice(0, MAX_ERROR_LENGTH) : null },
    });
  } catch (err) {
    console.error("[ai-runs] could not record run:", err instanceof Error ? err.message : err);
  }
}

/** Wraps ONE provider so each of its attempts is recorded. Wrap candidates, not the fallback chain. */
export function instrumentProvider(provider: AIProvider): AIProvider {
  return {
    name: provider.name,
    async complete<T = unknown>(input: AICompletionInput<T>): Promise<AICompletionResult<T>> {
      const started = Date.now();
      try {
        const result = await provider.complete(input);
        await recordRun({
          task: input.task,
          provider: provider.name,
          model: result.model ?? null,
          status: "SUCCESS",
          promptTokens: result.usage?.promptTokens ?? null,
          completionTokens: result.usage?.completionTokens ?? null,
          latencyMs: Date.now() - started,
          error: null,
        });
        return result;
      } catch (err) {
        await recordRun({
          task: input.task,
          provider: provider.name,
          model: null,
          status: "FAILED",
          promptTokens: null,
          completionTokens: null,
          latencyMs: Date.now() - started,
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
  };
}

export interface ProviderUsage {
  provider: string;
  runs: number;
  failures: number;
  promptTokens: number;
  completionTokens: number;
  avgLatencyMs: number;
  lastFailureAt: Date | null;
  lastError: string | null;
}

/** Per-provider usage over the last `days` days — the data behind a quota/health view. */
export async function getAiUsageSummary(days = 1): Promise<ProviderUsage[]> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [totals, failuresByProvider] = await Promise.all([
    db.aiRun.groupBy({
      by: ["provider"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
      _sum: { promptTokens: true, completionTokens: true },
      _avg: { latencyMs: true },
    }),
    db.aiRun.groupBy({
      by: ["provider"],
      where: { createdAt: { gte: since }, status: "FAILED" },
      _count: { _all: true },
      _max: { createdAt: true },
    }),
  ]);

  const failMap = new Map(failuresByProvider.map((f) => [f.provider, f]));
  const out: ProviderUsage[] = [];
  for (const t of totals) {
    const f = failMap.get(t.provider);
    const last = f?._max.createdAt
      ? await db.aiRun.findFirst({
          where: { provider: t.provider, status: "FAILED", createdAt: { gte: since } },
          orderBy: { createdAt: "desc" },
          select: { error: true },
        })
      : null;
    out.push({
      provider: t.provider,
      runs: t._count._all,
      failures: f?._count._all ?? 0,
      promptTokens: t._sum.promptTokens ?? 0,
      completionTokens: t._sum.completionTokens ?? 0,
      avgLatencyMs: Math.round(t._avg.latencyMs ?? 0),
      lastFailureAt: f?._max.createdAt ?? null,
      lastError: last?.error ?? null,
    });
  }
  return out.sort((a, b) => b.runs - a.runs);
}
