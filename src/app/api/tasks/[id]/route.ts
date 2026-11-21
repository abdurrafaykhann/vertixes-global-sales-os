import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { deleteTask, reassignTask, setTaskDone } from "@/server/services/crm/tasks-notes";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

const schema = z.object({ done: z.boolean().optional(), assigneeId: z.string().nullable().optional() });

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Nothing to change."]);
    if (parsed.data.done !== undefined) return { task: await setTaskDone(id, parsed.data.done, userId) };
    if (parsed.data.assigneeId !== undefined) return { task: await reassignTask(id, parsed.data.assigneeId, userId) };
    throw new CampaignValidationError(["Nothing to change."]);
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async (userId) => {
    await deleteTask(id, userId);
    return { ok: true };
  });
}
