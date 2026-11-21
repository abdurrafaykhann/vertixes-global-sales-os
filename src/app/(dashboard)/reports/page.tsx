import Link from "next/link";
import { Download } from "lucide-react";
import { PageShell } from "@/components/dashboard/page-shell";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SeriesChart } from "@/components/ui/series-chart";
import { formatMoney, STAGE_LABEL } from "@/server/services/crm/deals";
import { getActivitySeries, getAiUsage, getDeliverability, getFunnel, getPerformance, getPipeline, type Dimension, type PerformanceRow } from "@/server/services/reports/metrics";
import { RangeError, resolveRange, toDayString } from "@/server/services/reports/range";

export const dynamic = "force-dynamic";

const PRESETS = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "ytd", label: "This year" },
] as const;
const DIMENSIONS: { value: Dimension; label: string }[] = [
  { value: "angle", label: "Angle" },
  { value: "framework", label: "Framework" },
  { value: "inbox", label: "Inbox" },
  { value: "campaign", label: "Campaign" },
];

const pct = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(1)}%`);
const num = (n: number) => n.toLocaleString();

function Download_({ report, qs }: { report: string; qs: string }) {
  return (
    <a href={`/api/reports/${report}/csv?${qs}`} className={buttonClasses("secondary", "sm")}>
      <Download className="h-3.5 w-3.5" aria-hidden />
      CSV
    </a>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="bg-surface text-xs text-muted">
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={`px-5 py-2 font-medium ${i > 0 ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r[0])} className="border-t border-border">
              {r.map((c, i) => (i === 0 ? <th key={i} scope="row" className="px-5 py-2 font-medium">{c}</th> : <td key={i} className="px-5 py-2 text-right tabular-nums">{c}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ preset?: string; from?: string; to?: string; dim?: string }> }) {
  const sp = await searchParams;
  let range;
  let rangeError: string | null = null;
  try {
    range = resolveRange({ preset: sp.preset, from: sp.from, to: sp.to });
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    rangeError = e.message;
    range = resolveRange({});
  }
  const dim = (DIMENSIONS.find((d) => d.value === sp.dim)?.value ?? "angle") as Dimension;
  const qs = sp.from || sp.to ? new URLSearchParams({ ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}) }).toString() : `preset=${range.preset === "custom" ? "30d" : range.preset}`;
  const keep = (extra: Record<string, string>) => `/reports?${new URLSearchParams({ ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}), ...(!sp.from && !sp.to ? { preset: range.preset } : {}), ...extra }).toString()}`;

  const [activity, funnel, performance, deliverability, pipeline, ai] = await Promise.all([
    getActivitySeries(range), getFunnel(range), getPerformance(range, dim), getDeliverability(range), getPipeline(range), getAiUsage(range),
  ]);

  const perfRows = (rows: PerformanceRow[]) => rows.map((r) => [r.label, num(r.sent), num(r.replied), pct(r.replyRate), num(r.bounced), pct(r.bounceRate), num(r.meetings), pct(r.meetingRate)]);

  return (
    <PageShell title="Reports" description={`Every figure is counted from the records in the app for ${toDayString(range.from)} to ${toDayString(new Date(range.to.getTime() - 1))} (UTC). Where the data to answer something doesn't exist, you'll see a dash, never a guess.`}>
      <nav aria-label="Date range" className="flex flex-wrap items-center gap-2">
        {PRESETS.map((p) => (
          <Link key={p.value} href={`/reports?preset=${p.value}&dim=${dim}`} aria-current={!sp.from && !sp.to && range.preset === p.value ? "page" : undefined} className={`rounded-md border px-3 py-1.5 text-sm ${!sp.from && !sp.to && range.preset === p.value ? "border-border-strong bg-surface-raised font-medium" : "border-border text-muted hover:text-foreground"}`}>
            {p.label}
          </Link>
        ))}
        <form action="/reports" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="dim" value={dim} />
          <label className="flex items-center gap-1.5 text-[13px] text-muted">
            From
            <input type="date" name="from" defaultValue={sp.from ?? toDayString(range.from)} className="h-9 rounded-md border border-border-strong bg-surface-raised px-2 text-sm text-foreground" />
          </label>
          <label className="flex items-center gap-1.5 text-[13px] text-muted">
            To
            <input type="date" name="to" defaultValue={sp.to ?? toDayString(new Date(range.to.getTime() - 1))} className="h-9 rounded-md border border-border-strong bg-surface-raised px-2 text-sm text-foreground" />
          </label>
          <button type="submit" className={buttonClasses("secondary")}>Apply</button>
        </form>
      </nav>
      {rangeError && (
        <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm text-danger">
          {rangeError} Showing the last 30 days instead.
        </p>
      )}

      <Card>
        <CardHeader title="Activity over time" description={`Counted per ${activity.granularity}.`} action={<Download_ report="activity" qs={qs} />} />
        <div className="grid gap-6 px-5 py-4 md:grid-cols-2">
          {activity.series.map((s) => (
            <SeriesChart key={s.key} title={s.label} points={s.points} granularity={activity.granularity} total={s.total} />
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title="Funnel" description="Of the leads added in this period, how far they got. A lead counts at every stage it reached or passed." action={<Download_ report="funnel" qs={qs} />} />
        {funnel[0].count === 0 ? (
          <EmptyState title="No leads were added in this period" description="Pick a longer period to see how leads progress." />
        ) : (
          <Table head={["Stage", "Leads", "Of previous stage", "Of all added"]} rows={funnel.map((s) => [s.label, num(s.count), pct(s.fromPrevious), pct(s.fromStart)])} />
        )}
      </Card>

      <Card>
        <CardHeader title="Outreach performance" description="First emails sent in this period, and what happened to them." action={<Download_ report={`performance-${dim}`} qs={qs} />} />
        <div className="flex flex-wrap gap-2 border-b border-border px-5 py-3">
          {DIMENSIONS.map((d) => (
            <Link key={d.value} href={keep({ dim: d.value })} aria-current={d.value === dim ? "page" : undefined} className={`rounded-md border px-3 py-1 text-[13px] ${d.value === dim ? "border-border-strong bg-surface-raised font-medium" : "border-border text-muted hover:text-foreground"}`}>
              By {d.label.toLowerCase()}
            </Link>
          ))}
        </div>
        {performance.length === 0 ? (
          <EmptyState title="No first emails sent in this period" description="Small groups are shown as they are; weigh a rate by how many emails it is based on." />
        ) : (
          <Table head={[DIMENSIONS.find((d) => d.value === dim)!.label, "Sent", "Replied", "Reply rate", "Bounced", "Bounce rate", "Meetings", "Meeting rate"]} rows={perfRows(performance)} />
        )}
      </Card>

      <Card>
        <CardHeader title="Deliverability by inbox" description="First emails only (follow-ups don't record which inbox sent them). Spam complaints aren't reported back to us, so they aren't shown." action={<Download_ report="deliverability" qs={qs} />} />
        {deliverability.rows.length === 0 ? (
          <EmptyState title="No emails sent in this period" description="Deliverability appears once emails have gone out." />
        ) : (
          <Table head={["Inbox", "Sent", "Permanent bounces", "Bounce rate", "Replies", "Reply rate", "Unsubscribes", "Auto-replies"]} rows={deliverability.rows.map((r) => [r.label, num(r.sent), num(r.bounced), pct(r.bounceRate), num(r.replied), pct(r.replyRate), num(r.unsubscribed), num(r.autoReplies)])} />
        )}
      </Card>

      <Card>
        <CardHeader title="Pipeline" description="Deals opened and closed in this period." action={<Download_ report="pipeline" qs={qs} />} />
        <Table
          head={["Measure", "Deals", "Value"]}
          rows={[
            ["Opened", num(pipeline.created.count), formatMoney(pipeline.created.valueMinor)],
            ["Won", num(pipeline.won.count), formatMoney(pipeline.won.valueMinor)],
            ["Lost", num(pipeline.lost.count), "—"],
            ["Win rate", pct(pipeline.winRate), "—"],
          ]}
        />
        <div className="border-t border-border">
          <Table head={["Average time in stage (deals opened this period)", "Deals", "Days"]} rows={pipeline.avgDaysInStage.map((s) => [STAGE_LABEL[s.stage], num(s.deals), s.days === null ? "—" : s.days.toFixed(1)])} />
        </div>
      </Card>

      <Card>
        <CardHeader
          title="AI usage and cost"
          description={ai.costIsPartial ? `${num(ai.total.unpricedCalls)} of ${num(ai.total.calls)} calls have no price set, so the cost shown is a lower bound. Set prices under ai.prices in Settings.` : "Cost uses the prices you have set for each model."}
          action={<Download_ report="ai-usage" qs={qs} />}
        />
        {ai.total.calls === 0 ? (
          <EmptyState title="No AI calls in this period" description="Calls appear here as research, drafting and classification run." />
        ) : (
          <Table
            head={["Model", "Calls", "Failures", "Tokens in", "Tokens out", "Avg latency", "p95 latency", "Cost"]}
            rows={[ai.total, ...ai.byProvider].map((r) => [r.key, num(r.calls), num(r.failures), num(r.promptTokens), num(r.completionTokens), r.avgLatencyMs === null ? "—" : `${r.avgLatencyMs} ms`, r.p95LatencyMs === null ? "—" : `${r.p95LatencyMs} ms`, r.unpricedCalls === r.calls ? "No price set" : formatMoney(r.costMinor, ai.currency)])}
          />
        )}
      </Card>
    </PageShell>
  );
}
