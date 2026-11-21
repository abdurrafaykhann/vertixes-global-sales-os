import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";
import { addSuppression, listSuppressions } from "@/server/services/suppression";

export async function GET() {
  return handle(async () => ({ entries: await listSuppressions() }));
}

const schema = z
  .object({ email: z.string().max(320).optional(), domain: z.string().max(253).optional(), note: z.string().max(300).optional() })
  .refine((v) => Boolean(v.email?.trim()) !== Boolean(v.domain?.trim()), { message: "Give either an email address or a domain, not both." });

/** Anyone who can work in the app may ADD an entry: stopping mail is always safe. Removing one is administrators only. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError([parsed.error.issues[0]?.message ?? "Give an email address or a domain."]);
    try {
      return { entry: await addSuppression({ email: parsed.data.email?.trim() || undefined, domain: parsed.data.domain?.trim() || undefined, reason: "MANUAL", source: "manual", note: parsed.data.note, userId }) };
    } catch (err) {
      throw new CampaignValidationError([err instanceof Error ? err.message : "That couldn't be added."]);
    }
  }, 201);
}
