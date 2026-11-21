import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { addNote, listNotes } from "@/server/services/crm/tasks-notes";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => ({ notes: await listNotes(id) }));
}

const schema = z.object({ body: z.string().min(1).max(5000) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Write something in the note."]);
    return { note: await addNote(id, parsed.data.body, userId) };
  }, 201);
}
