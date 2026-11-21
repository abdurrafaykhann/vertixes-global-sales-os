import { db } from "@/server/db";

export interface FeedbackSummary {
  total: number;
  accepted: number;
  edited: number;
  rejected: number;
  /** Share of drafts sent exactly as written. */
  acceptanceRate: number | null;
  byIntent: { intent: string; total: number; accepted: number; edited: number; rejected: number }[];
}

/** How people treat AI-drafted replies: sent as written, edited first, or dismissed. */
export async function getFeedbackSummary(): Promise<FeedbackSummary> {
  const rows = await db.draftFeedback.groupBy({ by: ["intent", "action"], _count: { _all: true } });
  const byIntent = new Map<string, { intent: string; total: number; accepted: number; edited: number; rejected: number }>();
  let accepted = 0, edited = 0, rejected = 0;
  for (const r of rows) {
    const key = r.intent ?? "UNKNOWN";
    const e = byIntent.get(key) ?? { intent: key, total: 0, accepted: 0, edited: 0, rejected: 0 };
    const n = r._count._all;
    e.total += n;
    if (r.action === "ACCEPTED") { e.accepted += n; accepted += n; }
    else if (r.action === "EDITED") { e.edited += n; edited += n; }
    else { e.rejected += n; rejected += n; }
    byIntent.set(key, e);
  }
  const total = accepted + edited + rejected;
  return { total, accepted, edited, rejected, acceptanceRate: total === 0 ? null : accepted / total, byIntent: [...byIntent.values()].sort((a, b) => b.total - a.total) };
}
