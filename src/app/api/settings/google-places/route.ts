import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/server/auth";
import { getGooglePlacesUsage, setGooglePlacesMonthlyCap } from "@/server/services/settings";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const usage = await getGooglePlacesUsage();
  return NextResponse.json(usage);
}

const capSchema = z.object({ cap: z.number().int().min(0).max(100000) });

export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = capSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  await setGooglePlacesMonthlyCap(parsed.data.cap, session.user.id);
  const usage = await getGooglePlacesUsage();
  return NextResponse.json(usage);
}
