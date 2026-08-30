export interface WorkflowRunRow {
  id: string;
  workflowType: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  currentStage: string | null;
  progress: number;
  n8nExecutionId: string | null;
  errorMessage: string | null;
  retryCount: number;
  createdAt: string;
  finishedAt: string | null;
  company: { id: string; name: string };
  lead: { id: string } | null;
}
