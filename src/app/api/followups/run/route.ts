import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { runDueFollowUps } from "@/server/services/outreach";

/**
 * Manually-triggered follow-up processor — no background job runner
 * exists yet (n8n isn't wired for this until Phase 9). Call this from
 * an OS-level cron, a manual "Run due follow-ups" button, or later an
 * n8n Schedule Trigger without changing anything else.
 */
export async function POST() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const result = await runDueFollowUps();
  return NextResponse.json(result);
}
