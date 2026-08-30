import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { outreachSettingsSchema } from "@/lib/validation/outreach";
import {
  getDailySendLimit,
  setDailySendLimit,
  getFollowUpDayOffsets,
  setFollowUpDayOffsets,
  getDailySendUsage,
} from "@/server/services/settings";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [dailySendLimit, followUpDayOffsets, usage] = await Promise.all([
    getDailySendLimit(),
    getFollowUpDayOffsets(),
    getDailySendUsage(),
  ]);
  return NextResponse.json({ dailySendLimit, followUpDayOffsets, usage });
}

export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = outreachSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  await Promise.all([
    setDailySendLimit(parsed.data.dailySendLimit, session.user.id),
    setFollowUpDayOffsets(parsed.data.followUpDayOffsets, session.user.id),
  ]);

  const usage = await getDailySendUsage();
  return NextResponse.json({ ...parsed.data, usage });
}
