import { NextResponse } from "next/server";
import { verifyN8nWebhookSecret } from "@/server/services/n8n-auth";
import { jobStatusSchema } from "@/lib/validation/discovery";
import { upsertJobStatus } from "@/server/services/discovery-jobs";

/**
 * Progress callback for the n8n lead-discovery workflow (and future
 * automated jobs). Upserts a DiscoveryJob row so job status is visible
 * from the dashboard, the same way WorkflowRun/ImportBatch track other
 * async jobs. See docs/workflows.md §Automated lead discovery.
 */
export async function POST(req: Request) {
  if (!verifyN8nWebhookSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const parsed = jobStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const job = await upsertJobStatus(parsed.data);
  return NextResponse.json({ ok: true, job }, { status: 200 });
}
