import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { classifyReply } from "../conversations";
import { getConversationSettings } from "../settings";
import { runClassifierEval, type ClassifyFn, type EvalReport } from "./classifier-eval";
import { GOLDEN_REPLIES } from "./golden-replies";

/**
 * Runs the golden set through the REAL classifier (a live model: slow, and uses your AI quota, so it is run
 * on demand or on a schedule, never on every change) and stores the result so quality can be tracked over time.
 */
export const REPLY_EVAL_KIND = "reply-classifier";

export async function runAndStoreReplyEval(classify?: ClassifyFn, modelName?: string) {
  const settings = await getConversationSettings();
  const model = modelName ?? (await getAIProvider()).name;
  const fn: ClassifyFn =
    classify ??
    (async (text) => {
      const out = await classifyReply(text, null, "the company");
      return { intent: out.intent, confidence: out.confidence };
    });

  const report = await runClassifierEval(GOLDEN_REPLIES, fn, { legalKeywords: settings.legalKeywords, confidenceThreshold: settings.escalationConfidenceThreshold });
  const run = await db.evalRun.create({
    data: { kind: REPLY_EVAL_KIND, model, total: report.total, metrics: report as unknown as Prisma.InputJsonValue, passed: report.passed },
  });
  return { report, run };
}

export function listEvalRuns(kind: string = REPLY_EVAL_KIND, take = 10) {
  return db.evalRun.findMany({ where: { kind }, orderBy: { createdAt: "desc" }, take });
}

export function asReport(metrics: unknown): EvalReport | null {
  const m = metrics as Partial<EvalReport> | null;
  return m && typeof m.total === "number" && typeof m.priceRecall === "number" ? (m as EvalReport) : null;
}
