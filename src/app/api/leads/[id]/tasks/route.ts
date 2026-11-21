import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { addTask } from "@/server/services/crm/tasks-notes";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

const schema = z.object({
  title: z.string().min(1).max(200),
  notes: z.string().max(2000).nullish(),
  dueAt: z.string().datetime().nullish(),
  assigneeId: z.string().nullish(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["A task needs a title."]);
    const { dueAt, ...rest } = parsed.data;
    return { task: await addTask(id, { ...rest, dueAt: dueAt ? new Date(dueAt) : null }, userId) };
  }, 201);
}
