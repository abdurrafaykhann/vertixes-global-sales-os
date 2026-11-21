import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { asReport, listEvalRuns } from "@/server/services/evals/run-eval";
import { getFeedbackSummary } from "@/server/services/reply-feedback";

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** How the AI reply drafts are being used, and the latest measured quality of the reply classifier. */
export async function ReplyQualityPanel() {
  const [feedback, runs] = await Promise.all([getFeedbackSummary(), listEvalRuns("reply-classifier", 1)]);
  const latest = runs[0] ?? null;
  const report = latest ? asReport(latest.metrics) : null;

  return (
    <Card>
      <CardHeader title="Reply quality" description="How people treat AI-drafted replies, and how well the classifier does on a labelled test set." />
      <div className="grid gap-6 px-5 py-4 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-[13px] font-medium">Drafts you&apos;ve handled</h3>
          {feedback.total === 0 ? (
            <p className="text-[13px] text-muted">Nothing yet. Each draft you send, edit or dismiss is counted here.</p>
          ) : (
            <>
              <p className="text-sm tabular-nums">
                {feedback.accepted} sent as written · {feedback.edited} edited · {feedback.rejected} dismissed
              </p>
              {feedback.acceptanceRate !== null && <p className="mt-1 text-[13px] text-muted">{pct(feedback.acceptanceRate)} were sent without changes.</p>}
            </>
          )}
        </div>
        <div>
          <div className="mb-2 flex items-center gap-2">
            <h3 className="text-[13px] font-medium">Classifier test</h3>
            {latest && <Badge tone={latest.passed ? "success" : "danger"}>{latest.passed ? "Passing" : "Failing"}</Badge>}
          </div>
          {!report || !latest ? (
            <p className="text-[13px] text-muted">
              Not run yet. Run <code className="font-mono">npm run eval:classifier</code> to measure it against {" "}
              the labelled replies.
            </p>
          ) : (
            <>
              <p className="text-sm tabular-nums">
                Pricing reaches a person {pct(report.priceRecall)} · legal {pct(report.legalRecall)} · requests to stop honoured {pct(report.stopRecall)}
              </p>
              <p className="mt-1 text-[13px] text-muted">
                Intent accuracy {pct(report.intentAccuracy)} on {report.total} replies ({latest.model ?? "unknown model"}), {latest.createdAt.toLocaleDateString()}.
              </p>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
