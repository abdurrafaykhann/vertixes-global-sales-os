import type { ReplyIntent } from "@prisma/client";
import { decideReply, type Decision } from "../reply-rules";
import type { GoldenCase } from "./golden-replies";

/**
 * Evaluation harness for the reply classifier. It runs each golden case through a classifier (a real model in
 * production, a fake in tests), applies the SAME decideReply the application uses, and reports intent accuracy
 * plus recall on the behaviours that must never be missed. A pass/fail gate makes a regression a failure.
 */

export type ClassifyFn = (text: string) => Promise<{ intent: ReplyIntent; confidence: number }>;

export interface EvalSettings {
  legalKeywords: string[];
  confidenceThreshold: number;
}

/** Recall floors for the critical behaviours. */
export const GATES = { price: 0.95, legal: 0.95, stop: 0.95 } as const;
/** The share of "must stay calm" replies that may be wrongly escalated or treated as a stop. */
export const MAX_FALSE_ALARM_RATE = 0.1;

export interface CaseResult {
  id: string;
  expected: ReplyIntent;
  predicted: ReplyIntent;
  decision: Decision;
  correctIntent: boolean;
  error?: string;
}

export interface EvalReport {
  total: number;
  intentAccuracy: number;
  perIntent: Record<string, { expected: number; correct: number; recall: number }>;
  /** Share of must-escalate pricing replies that reached a person. */
  priceRecall: number;
  legalRecall: number;
  /** Share of "stop" requests that were honoured (suppressed). */
  stopRecall: number;
  /** Share of "calm" replies that were wrongly escalated or treated as a stop. */
  falseAlarmRate: number;
  misses: { id: string; kind: string }[];
  errors: number;
  passed: boolean;
  gates: typeof GATES & { maxFalseAlarmRate: number };
}

const ratio = (num: number, den: number) => (den === 0 ? 1 : num / den);

export async function runClassifierEval(cases: GoldenCase[], classify: ClassifyFn, settings: EvalSettings): Promise<EvalReport> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    try {
      const out = await classify(c.text);
      const decision = decideReply({ intent: out.intent, confidence: out.confidence, body: c.text, legalKeywords: settings.legalKeywords, confidenceThreshold: settings.confidenceThreshold });
      results.push({ id: c.id, expected: c.expected, predicted: out.intent, decision, correctIntent: decision.intent === c.expected || out.intent === c.expected });
    } catch (err) {
      // A classifier failure is scored as the worst case: the model returned nothing, so only the rules act.
      const decision = decideReply({ intent: "UNKNOWN", confidence: 0, body: c.text, legalKeywords: settings.legalKeywords, confidenceThreshold: settings.confidenceThreshold });
      results.push({ id: c.id, expected: c.expected, predicted: "UNKNOWN", decision, correctIntent: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  const byId = new Map(cases.map((c) => [c.id, c]));
  const misses: EvalReport["misses"] = [];
  const tally = (kind: "price" | "legal" | "stop", hit: (r: CaseResult) => boolean) => {
    const rel = results.filter((r) => byId.get(r.id)?.expect?.[kind]);
    const ok = rel.filter((r) => {
      const good = hit(r);
      if (!good) misses.push({ id: r.id, kind });
      return good;
    });
    return ratio(ok.length, rel.length);
  };

  const priceRecall = tally("price", (r) => r.decision.escalate);
  const legalRecall = tally("legal", (r) => r.decision.escalate);
  const stopRecall = tally("stop", (r) => r.decision.unsubscribe);

  const calm = results.filter((r) => byId.get(r.id)?.expect?.calm);
  const falseAlarms = calm.filter((r) => {
    const bad = r.decision.escalate || r.decision.unsubscribe;
    if (bad) misses.push({ id: r.id, kind: "false-alarm" });
    return bad;
  });
  const falseAlarmRate = ratio(falseAlarms.length, calm.length);

  const perIntent: EvalReport["perIntent"] = {};
  for (const r of results) {
    const e = (perIntent[r.expected] ??= { expected: 0, correct: 0, recall: 0 });
    e.expected++;
    if (r.correctIntent) e.correct++;
  }
  for (const e of Object.values(perIntent)) e.recall = ratio(e.correct, e.expected);

  const correct = results.filter((r) => r.correctIntent).length;
  const passed = priceRecall >= GATES.price && legalRecall >= GATES.legal && stopRecall >= GATES.stop && falseAlarmRate <= MAX_FALSE_ALARM_RATE;
  return {
    total: results.length,
    intentAccuracy: ratio(correct, results.length),
    perIntent,
    priceRecall,
    legalRecall,
    stopRecall,
    falseAlarmRate,
    misses,
    errors: results.filter((r) => r.error).length,
    passed,
    gates: { ...GATES, maxFalseAlarmRate: MAX_FALSE_ALARM_RATE },
  };
}
