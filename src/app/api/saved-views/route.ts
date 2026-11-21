import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { listViews, saveView } from "@/server/services/crm/saved-views";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

export async function GET() {
  return handle(async (userId) => ({ views: await listViews(userId) }));
}

const schema = z.object({ name: z.string().min(1).max(80), query: z.unknown(), shared: z.boolean().optional() });

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Give the view a name."]);
    const view = await saveView(parsed.data, userId);
    return { view: { id: view.id, name: view.name } };
  }, 201);
}
