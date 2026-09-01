import { NextResponse } from "next/server";
import { runBackgroundJobTick, verifyJobToken } from "@/server/services/background-jobs";

// Give each single-lead tick room to actually finish (a research chain
// is several sequential AI calls) instead of the platform default,
// which is far too short for that — see background-jobs.ts.
export const maxDuration = 60;

/**
 * Internal, self-invoked only: a job's own tick triggers the next one
 * itself (background-jobs.ts's triggerTick), and getBackgroundJob
 * re-triggers a stalled job the same way. Not meant to be called by the
 * browser — protected by a per-job HMAC token so an outsider can't
 * spend AI-call budget by hitting it directly.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = req.headers.get("x-job-token");
  if (!verifyJobToken(id, token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await runBackgroundJobTick(id);
  return NextResponse.json({ ok: true });
}
