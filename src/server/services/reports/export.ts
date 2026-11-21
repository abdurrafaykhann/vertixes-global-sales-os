import { toCsv, type CsvCell } from "./csv";
import { getActivitySeries, getAiUsage, getDeliverability, getFunnel, getPerformance, getPipeline, type Dimension } from "./metrics";
import { bucketLabel, toDayString, type DateRange } from "./range";

/** Every report that can be downloaded as CSV, with the exact rows shown on screen (so the file and the page can't disagree). */
export const REPORT_NAMES = ["activity", "funnel", "performance-angle", "performance-framework", "performance-inbox", "performance-campaign", "deliverability", "pipeline", "ai-usage"] as const;
export type ReportName = (typeof REPORT_NAMES)[number];

const pct = (v: number | null): CsvCell => (v === null ? "" : Math.round(v * 1000) / 10);

export async function buildReportCsv(name: ReportName, range: DateRange): Promise<{ filename: string; csv: string }> {
  const span = `${toDayString(range.from)}_to_${toDayString(new Date(range.to.getTime() - 1))}`;
  const filename = `vertixes-${name}-${span}.csv`;

  if (name === "activity") {
    const a = await getActivitySeries(range);
    const rows = a.series[0].points.map((p, i) => [bucketLabel(p.start, a.granularity), toDayString(p.start), ...a.series.map((s) => s.points[i].value)]);
    return { filename, csv: toCsv(["Period", "Period start", ...a.series.map((s) => s.label)], rows) };
  }
  if (name === "funnel") {
    const f = await getFunnel(range);
    return { filename, csv: toCsv(["Stage", "Leads", "% of previous stage", "% of leads added"], f.map((s) => [s.label, s.count, pct(s.fromPrevious), pct(s.fromStart)])) };
  }
  if (name.startsWith("performance-")) {
    const dim = name.slice("performance-".length) as Dimension;
    const rows = await getPerformance(range, dim);
    return { filename, csv: toCsv([dim[0].toUpperCase() + dim.slice(1), "Sent", "Replied", "Reply rate %", "Bounced", "Bounce rate %", "Unsubscribed", "Meetings", "Meeting rate %"], rows.map((r) => [r.label, r.sent, r.replied, pct(r.replyRate), r.bounced, pct(r.bounceRate), r.unsubscribed, r.meetings, pct(r.meetingRate)])) };
  }
  if (name === "deliverability") {
    const d = await getDeliverability(range);
    return { filename, csv: toCsv(["Inbox", "First emails sent", "Permanent bounces", "Bounce rate %", "Replies", "Reply rate %", "Unsubscribes", "Auto-replies"], d.rows.map((r) => [r.label, r.sent, r.bounced, pct(r.bounceRate), r.replied, pct(r.replyRate), r.unsubscribed, r.autoReplies])) };
  }
  if (name === "pipeline") {
    const p = await getPipeline(range);
    const rows: CsvCell[][] = [
      ["Deals opened", p.created.count, p.created.valueMinor / 100],
      ["Deals won", p.won.count, p.won.valueMinor / 100],
      ["Deals lost", p.lost.count, ""],
      ["Win rate %", pct(p.winRate), ""],
      ...p.avgDaysInStage.map((s) => [`Average days in ${s.stage.toLowerCase()}`, s.days === null ? "" : Math.round(s.days * 10) / 10, ""]),
    ];
    return { filename, csv: toCsv(["Measure", "Value", "Value (currency units)"], rows) };
  }
  const u = await getAiUsage(range);
  const rows = [u.total, ...u.byProvider.map((r) => r), ...u.byTask.map((r) => r)];
  return { filename, csv: toCsv(["Group", "Calls", "Failures", "Prompt tokens", "Completion tokens", "Avg latency ms", "p95 latency ms", `Cost (${u.currency}, minor units)`, "Unpriced calls"], rows.map((r) => [r.key, r.calls, r.failures, r.promptTokens, r.completionTokens, r.avgLatencyMs, r.p95LatencyMs, r.costMinor, r.unpricedCalls])) };
}
