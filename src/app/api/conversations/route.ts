import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { listConversations } from "@/server/services/conversations";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const conversations = await listConversations();
  return NextResponse.json({ conversations });
}
