import { z } from "zod";
import { getDefaultSendWindow, setDefaultSendWindow } from "@/server/services/outreach-campaigns/default-window";
import { handle } from "@/server/services/outreach-campaigns/http";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

const schema = z.object({
  timezone: z.string().min(1),
  days: z.array(z.number().int().min(0).max(6)).min(1),
  startHour: z.number().int().min(0).max(23),
  endHour: z.number().int().min(1).max(24),
});

export async function GET() {
  return handle(async () => ({ window: await getDefaultSendWindow() }));
}

export async function PUT(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(parsed.error.issues.map((i) => i.message));
    return { window: await setDefaultSendWindow(parsed.data, userId) };
  });
}
