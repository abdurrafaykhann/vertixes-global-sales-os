import { NextResponse } from "next/server";
import { runResearchPipeline, verifyResearchContinueToken } from "@/server/services/research";

// One research stage (website audit + business research, OR problem
// discovery, OR solution matching + sales intelligence + opportunity
// scoring) runs per invocation — see research.ts's runResearchPipeline
// for why the whole chain doesn't fit the platform default.
export const maxDuration = 60;

/**
 * Internal, self-invoked only — a research pipeline's own stage
 * triggers the next one itself (research.ts's triggerResearchContinue).
 * Not meant to be called by the browser — protected by a per-job HMAC
 * token, same pattern as /api/jobs/[id]/tick.
 */
export async function POST(req: Request, { params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const token = req.headers.get("x-research-token");
  if (!verifyResearchContinueToken(jobId, token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await runResearchPipeline(jobId);
  return NextResponse.json({ ok: true });
}
