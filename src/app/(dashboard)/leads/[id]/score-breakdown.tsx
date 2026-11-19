import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import type { ScoreBreakdown } from "@/server/services/scoring/lead-score";

const CONFIDENCE: Record<ScoreBreakdown["confidence"], { tone: BadgeTone; label: string; hint: string }> = {
  high: { tone: "success", label: "High confidence", hint: "Every part of the score could be assessed." },
  medium: { tone: "warning", label: "Medium confidence", hint: "One or two parts couldn't be assessed from the data on file." },
  low: { tone: "danger", label: "Low confidence", hint: "Several parts couldn't be assessed, so treat this score as provisional." },
};

/** Shows exactly how the lead score was built, including what couldn't be assessed. */
export function ScoreBreakdownCard({ breakdown, legacyScore }: { breakdown: ScoreBreakdown | null; legacyScore: number | null }) {
  if (!breakdown) {
    return (
      <Card>
        <CardHeader title="Why this score" />
        <p className="px-5 py-4 text-sm text-muted">
          {legacyScore == null
            ? "This lead hasn't been scored yet. Run Qualify to score it."
            : `This lead's score of ${legacyScore} was set before scores came with an explanation. Run Qualify again to see how it breaks down.`}
        </p>
      </Card>
    );
  }
  const c = CONFIDENCE[breakdown.confidence];
  return (
    <Card>
      <CardHeader title="Why this score" action={<Badge tone={c.tone} title={c.hint}>{c.label}</Badge>} />
      <div className="flex flex-col gap-4 px-5 py-4">
        <p className="text-[13px] text-muted">
          {breakdown.earned} of {breakdown.assessableMax} assessable points
          {breakdown.assessableMax < 100 ? `, shown out of 100 (${breakdown.score})` : ""}. The AI contributes at most 15 points; the rest comes from data on file.
        </p>
        <ul className="flex flex-col gap-3">
          {breakdown.components.map((k) => (
            <li key={k.key} className="flex flex-col gap-1 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{k.label}</span>
                <span className="tabular-nums text-muted">{k.available ? `${k.points} / ${k.max}` : "not assessed"}</span>
              </div>
              <div
                role="progressbar"
                aria-label={k.label}
                aria-valuemin={0}
                aria-valuemax={k.max}
                aria-valuenow={k.available ? k.points : 0}
                className="h-1.5 overflow-hidden rounded-full bg-surface"
              >
                <div className="h-full rounded-full bg-accent" style={{ width: k.available ? `${(k.points / k.max) * 100}%` : "0%" }} />
              </div>
              <p className="text-xs text-muted">{k.detail}</p>
            </li>
          ))}
        </ul>
        <time dateTime={breakdown.computedAt} className="text-xs tabular-nums text-muted">
          Computed {new Date(breakdown.computedAt).toLocaleString()}
        </time>
      </div>
    </Card>
  );
}
