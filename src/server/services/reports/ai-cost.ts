/**
 * AI usage and cost from AiRun. Token counts and latencies are recorded facts. COST needs a price, and prices
 * are not recorded by the providers, so they come from a table the person maintains in Settings. A run with no
 * price is counted as "unpriced" and contributes nothing to the total, which is then labelled partial. Nothing
 * is guessed, and free-tier models correctly show a cost of zero only if you say their price is zero.
 */

export interface ModelPrice {
  /** Price per one million tokens, in minor units of `currency` (pence/cents) to avoid floats in storage. */
  inputPerMillion: number;
  outputPerMillion: number;
  currency: string;
}

/** Keys are "provider/model" or just "provider" (applies to every model of that provider). */
export type PriceTable = Record<string, ModelPrice>;

export interface RunLike {
  task: string;
  provider: string;
  model: string | null;
  status: string;
  promptTokens: number | null;
  completionTokens: number | null;
  latencyMs: number;
}

export function priceFor(table: PriceTable, provider: string, model: string | null): ModelPrice | null {
  return (model ? table[`${provider}/${model}`] : undefined) ?? table[provider] ?? null;
}

/** Cost of one run in minor units (fractional), or null when there is no price or the token counts are unknown. */
export function runCostMinor(run: RunLike, table: PriceTable): number | null {
  const p = priceFor(table, run.provider, run.model);
  if (!p || run.promptTokens == null || run.completionTokens == null) return null;
  return (run.promptTokens * p.inputPerMillion + run.completionTokens * p.outputPerMillion) / 1_000_000;
}

export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  // Nearest-rank: the smallest value with at least p% of the data at or below it.
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

export interface UsageRow {
  key: string;
  calls: number;
  failures: number;
  promptTokens: number;
  completionTokens: number;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  costMinor: number;
  unpricedCalls: number;
}

function summarise(key: string, runs: RunLike[], table: PriceTable): UsageRow {
  const latencies = runs.map((r) => r.latencyMs).sort((a, b) => a - b);
  let cost = 0;
  let unpriced = 0;
  for (const r of runs) {
    const c = runCostMinor(r, table);
    if (c === null) unpriced++;
    else cost += c;
  }
  return {
    key,
    calls: runs.length,
    failures: runs.filter((r) => r.status !== "SUCCESS").length,
    promptTokens: runs.reduce((s, r) => s + (r.promptTokens ?? 0), 0),
    completionTokens: runs.reduce((s, r) => s + (r.completionTokens ?? 0), 0),
    avgLatencyMs: runs.length ? Math.round(runs.reduce((s, r) => s + r.latencyMs, 0) / runs.length) : null,
    p95LatencyMs: percentile(latencies, 95),
    costMinor: Math.round(cost),
    unpricedCalls: unpriced,
  };
}

export interface UsageReport {
  total: UsageRow;
  byTask: UsageRow[];
  byProvider: UsageRow[];
  /** True when some calls had no price, so the cost total is a lower bound. */
  costIsPartial: boolean;
  currency: string;
}

export function buildUsageReport(runs: RunLike[], table: PriceTable): UsageReport {
  const group = (keyOf: (r: RunLike) => string) => {
    const m = new Map<string, RunLike[]>();
    for (const r of runs) m.set(keyOf(r), [...(m.get(keyOf(r)) ?? []), r]);
    return [...m.entries()].map(([k, v]) => summarise(k, v, table)).sort((a, b) => b.calls - a.calls || a.key.localeCompare(b.key));
  };
  const total = summarise("All", runs, table);
  const currencies = new Set(Object.values(table).map((p) => p.currency));
  return {
    total,
    byTask: group((r) => r.task),
    byProvider: group((r) => (r.model ? `${r.provider}/${r.model}` : r.provider)),
    costIsPartial: total.unpricedCalls > 0,
    currency: currencies.size === 1 ? [...currencies][0] : "GBP",
  };
}
