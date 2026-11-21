import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { runLegacyFollowUpTick } from "@/server/services/outreach-campaigns/runner";

/**
 * Runs the follow-up scheduler now instead of waiting for the next scheduled run (every 15 minutes). The
 * scheduler does not depend on this: it is only here to look at the result immediately. It does exactly what
 * the scheduled run does, so it can never send anything a person hasn't approved.
 */
export async function POST() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const result = await runLegacyFollowUpTick();
  return NextResponse.json(result);
}
