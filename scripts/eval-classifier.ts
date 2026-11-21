// Runs the reply-classifier golden set against the configured live AI model and stores the result.
//
//   npm run eval:classifier
//
// Not part of CI: it calls a real model (slow, uses quota). Run it after changing a prompt, a model, or the
// reply rules, and on a schedule if you want a quality trend. Exits non-zero if a gate fails.
import "dotenv/config";
import { db } from "@/server/db";
import { runAndStoreReplyEval } from "@/server/services/evals/run-eval";

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

(async () => {
  try {
    const { report, run } = await runAndStoreReplyEval();
    console.log(`Reply classifier eval (${run.model ?? "unknown model"}), ${report.total} cases`);
    console.log(`  intent accuracy   ${pct(report.intentAccuracy)}`);
    console.log(`  pricing escalated ${pct(report.priceRecall)}  (gate ${pct(report.gates.price)})`);
    console.log(`  legal escalated   ${pct(report.legalRecall)}  (gate ${pct(report.gates.legal)})`);
    console.log(`  stop honoured     ${pct(report.stopRecall)}  (gate ${pct(report.gates.stop)})`);
    console.log(`  false alarms      ${pct(report.falseAlarmRate)}  (max ${pct(report.gates.maxFalseAlarmRate)})`);
    if (report.errors) console.log(`  classifier errors ${report.errors}`);
    for (const m of report.misses) console.log(`  miss: ${m.id} (${m.kind})`);
    console.log(report.passed ? "PASSED" : "FAILED");
    process.exitCode = report.passed ? 0 : 1;
  } catch (err) {
    console.error("Could not run the evaluation:", err instanceof Error ? err.message : err);
    process.exitCode = 2;
  } finally {
    await db.$disconnect();
  }
})();
