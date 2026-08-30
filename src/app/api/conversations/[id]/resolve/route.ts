import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { resolveConversation } from "@/server/services/conversations";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const conversation = await resolveConversation(id);
  return NextResponse.json({ conversation });
}
