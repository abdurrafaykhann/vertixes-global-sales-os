import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { campaignInputSchema } from "@/lib/validation/crm";
import { createCampaign, listCampaigns } from "@/server/services/campaigns";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const campaigns = await listCampaigns();
  return NextResponse.json({ campaigns });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = campaignInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const result = await createCampaign(parsed.data, session.user.id);
  return NextResponse.json(result, { status: 201 });
}
