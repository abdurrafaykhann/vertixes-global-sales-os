import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getLatestResearchBundle } from "@/server/services/research-retrieval";

/**
 * Aggregate retrieval endpoint — covers "retrieving research reports",
 * "retrieving evidence", and "retrieving problems" (each nested inside
 * the report/problem it belongs to) in one call, since the dashboard
 * always needs them together. Evidence and problems are also reachable
 * standalone via the report's `evidence` array and each problem's
 * `evidence` array respectively — see docs/agent-system.md.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ companyId: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { companyId } = await params;
  const report = await getLatestResearchBundle(companyId);
  return NextResponse.json({ report });
}
