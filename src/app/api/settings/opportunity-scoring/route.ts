import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { opportunityScoringConfigSchema } from "@/lib/validation/opportunity";
import { getOpportunityScoringConfig, updateOpportunityScoringConfig } from "@/server/services/settings";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const config = await getOpportunityScoringConfig();
  return NextResponse.json(config);
}

export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = opportunityScoringConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const config = await updateOpportunityScoringConfig(parsed.data, session.user.id);
  return NextResponse.json(config);
}
