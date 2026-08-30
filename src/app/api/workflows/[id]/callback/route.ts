import { NextResponse } from "next/server";
import { verifyN8nWebhookSecret } from "@/server/services/n8n-auth";
import { workflowRunCallbackSchema } from "@/lib/validation/workflow-runs";
import { applyWorkflowRunCallback } from "@/server/services/n8n-callback";

/**
 * Generic status/progress callback for any WorkflowRun n8n is
 * executing — see docs/workflows.md §n8n integration boundary. n8n
 * writes the actual business data (ResearchReport, etc.) directly to
 * Postgres itself; this route only updates the WorkflowRun's own
 * tracking fields (and the small set of side effects the in-process
 * executor also applies, e.g. syncing Lead.researchStatus).
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!verifyN8nWebhookSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const body = await req.json();
  const parsed = workflowRunCallbackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const job = await applyWorkflowRunCallback(id, parsed.data);
  if (!job) return NextResponse.json({ error: "Workflow run not found" }, { status: 404 });

  return NextResponse.json({ ok: true, job }, { status: 200 });
}
