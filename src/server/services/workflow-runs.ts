import { db } from "@/server/db";
import type { WorkflowStatus, WorkflowType } from "@prisma/client";

export async function createWorkflowRun(input: {
  workflowType: WorkflowType;
  companyId: string;
  leadId?: string;
  retryCount?: number;
}) {
  return db.workflowRun.create({
    data: {
      workflowType: input.workflowType,
      companyId: input.companyId,
      leadId: input.leadId,
      retryCount: input.retryCount ?? 0,
      status: "QUEUED",
      progress: 0,
    },
  });
}

export async function updateWorkflowRun(
  id: string,
  data: {
    status?: WorkflowStatus;
    currentStage?: string;
    progress?: number;
    errorMessage?: string | null;
    startedAt?: Date;
    finishedAt?: Date;
  },
) {
  return db.workflowRun.update({ where: { id }, data });
}

export async function getWorkflowRun(id: string) {
  return db.workflowRun.findUnique({ where: { id } });
}

export async function getLatestWorkflowRunForLead(leadId: string) {
  return db.workflowRun.findFirst({
    where: { leadId },
    orderBy: { createdAt: "desc" },
  });
}
