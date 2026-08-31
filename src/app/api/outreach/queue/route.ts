import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getOutreachQueue } from "@/server/services/outreach-queue";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const queue = await getOutreachQueue();
  return NextResponse.json({ queue });
}
