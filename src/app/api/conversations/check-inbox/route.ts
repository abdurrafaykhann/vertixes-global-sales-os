import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { checkInboxAndClassify } from "@/server/services/conversations";

/**
 * Manually-triggered inbox check — no background job runner exists yet
 * (same limitation as /api/followups/run). Call from a button, an
 * OS-level cron, or later an n8n Schedule Trigger without changing
 * anything else.
 */
export async function POST() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const result = await checkInboxAndClassify();
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to check inbox." },
      { status: 400 },
    );
  }
}
