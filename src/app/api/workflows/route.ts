import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { listWorkflowRuns } from "@/server/services/workflow-runs";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const runs = await listWorkflowRuns();
  return NextResponse.json({ runs });
}
