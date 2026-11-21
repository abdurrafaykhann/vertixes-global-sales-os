import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { getKillSwitch, setKillSwitch } from "@/server/services/outreach-campaigns/kill-switch";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

export async function GET() {
  return handle(async () => ({ killSwitch: await getKillSwitch() }));
}

const schema = z.object({ on: z.boolean(), reason: z.string().max(300).optional() });

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Say whether to turn the kill switch on or off."]);
    return { killSwitch: await setKillSwitch(parsed.data.on, userId, parsed.data.reason) };
  });
}
