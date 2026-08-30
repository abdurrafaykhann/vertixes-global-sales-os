import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { conversationSettingsSchema } from "@/lib/validation/conversations";
import { getConversationSettings, updateConversationSettings } from "@/server/services/settings";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const settings = await getConversationSettings();
  return NextResponse.json(settings);
}

export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = conversationSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const settings = await updateConversationSettings(parsed.data, session.user.id);
  return NextResponse.json(settings);
}
