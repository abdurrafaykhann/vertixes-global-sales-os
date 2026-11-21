import { bucketLabel, type Granularity, type SeriesPoint } from "@/server/services/reports/range";

/**
 * A bar chart that is also a table. The SVG is a picture with a text description for screen readers, and the
 * exact numbers are always one click away in a real table (no colour, hover or sight needed). Server-rendered:
 * no client JavaScript.
 */
export function SeriesChart({ title, points, granularity, total }: { title: string; points: SeriesPoint[]; granularity: Granularity; total: number }) {
  const max = Math.max(1, ...points.map((p) => p.value));
  const W = 560;
  const H = 120;
  const gap = points.length > 60 ? 0.5 : 2;
  const bw = Math.max(1, (W - gap * (points.length - 1)) / Math.max(1, points.length));
  const peak = points.reduce((best, p) => (p.value > best.value ? p : best), points[0] ?? { start: new Date(0), value: 0 });
  const summary = `${title}: ${total} in total across ${points.length} ${granularity}${points.length === 1 ? "" : "s"}${total > 0 ? `, highest ${peak.value} in ${bucketLabel(peak.start, granularity)}` : ""}.`;

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{title}</span>
        <span className="tabular-nums text-muted">{total.toLocaleString()}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} className="h-24 w-full" preserveAspectRatio="none">
        <line x1="0" y1={H - 0.5} x2={W} y2={H - 0.5} className="stroke-border-strong" strokeWidth="1" />
        {points.map((p, i) => {
          const h = p.value === 0 ? 0 : Math.max(2, (p.value / max) * (H - 8));
          return <rect key={p.start.toISOString()} x={i * (bw + gap)} y={H - 1 - h} width={bw} height={h} rx="1" className="fill-accent" />;
        })}
      </svg>
      <details className="text-[13px]">
        <summary className="cursor-pointer text-muted hover:text-foreground">Show as a table</summary>
        <div className="mt-2 max-h-56 overflow-auto rounded-md border border-border">
          <table className="w-full text-left">
            <caption className="sr-only">{summary}</caption>
            <thead className="sticky top-0 bg-surface text-xs text-muted">
              <tr>
                <th scope="col" className="px-3 py-1.5 font-medium">{granularity === "day" ? "Day" : granularity === "week" ? "Week" : "Month"}</th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">Count</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.start.toISOString()} className="border-t border-border">
                  <th scope="row" className="px-3 py-1.5 font-normal">{bucketLabel(p.start, granularity)}</th>
                  <td className="px-3 py-1.5 text-right tabular-nums">{p.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
