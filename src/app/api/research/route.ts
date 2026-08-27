import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { startResearchSchema } from "@/lib/validation/research";
import { startResearch } from "@/server/services/research";
import { listWorkflowRunsForLead } from "@/server/services/research-retrieval";

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const leadId = url.searchParams.get("leadId");
  if (!leadId) {
    return NextResponse.json({ error: "leadId query param is required" }, { status: 400 });
  }

  const jobs = await listWorkflowRunsForLead(leadId);
  return NextResponse.json({ jobs });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = startResearchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const job = await startResearch(parsed.data.leadId);
    return NextResponse.json({ job }, { status: 202 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not start research." },
      { status: 400 },
    );
  }
}
