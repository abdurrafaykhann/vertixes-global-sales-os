import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { listFollowUps } from "@/server/services/outreach";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const followUps = await listFollowUps();
  return NextResponse.json({ followUps });
}
