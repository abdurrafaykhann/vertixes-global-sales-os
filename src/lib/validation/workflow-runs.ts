import { z } from "zod";

// Generic status-callback contract for any n8n-executed WorkflowRun —
// see docs/workflows.md §n8n integration boundary. n8n calls
// POST /api/workflows/[id]/callback with a signed webhook secret while
// it runs the step externally; the app never becomes the source of
// truth for the underlying business data (ResearchReport, etc.) —
// that's written directly to Postgres by n8n's own steps. This route
// only updates the WorkflowRun's own tracking fields.
export const WORKFLOW_RUN_STATUSES = ["QUEUED", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"] as const;

export const workflowRunCallbackSchema = z.object({
  status: z.enum(WORKFLOW_RUN_STATUSES).optional(),
  currentStage: z.string().nullable().optional(),
  progress: z.number().int().min(0).max(100).optional(),
  errorMessage: z.string().nullable().optional(),
  n8nExecutionId: z.string().nullable().optional(),
});
export type WorkflowRunCallback = z.infer<typeof workflowRunCallbackSchema>;
