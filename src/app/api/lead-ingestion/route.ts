import { NextResponse } from "next/server";
import { verifyN8nWebhookSecret } from "@/server/services/n8n-auth";
import { leadIngestionSchema } from "@/lib/validation/discovery";
import { ingestDiscoveryBatch } from "@/server/services/discovery-jobs";

/**
 * Receives cleaned lead candidates from the n8n lead-discovery
 * workflow (or any future automated source) and routes them through
 * the same shared ingestion layer CSV import and manual entry use.
 * n8n is the orchestrator; this endpoint — and Postgres — remain the
 * source of truth. See docs/workflows.md §Automated lead discovery.
 */
export async function POST(req: Request) {
  if (!verifyN8nWebhookSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const parsed = leadIngestionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const result = await ingestDiscoveryBatch({
    jobId: parsed.data.jobId,
    campaignId: parsed.data.campaignId,
    sourceProvider: parsed.data.sourceProvider,
    candidates: parsed.data.candidates,
  });

  return NextResponse.json(result, { status: 200 });
}
