import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getAnalyticsSnapshot } from "@/server/services/analytics";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const snapshot = await getAnalyticsSnapshot();
  return NextResponse.json(snapshot);
}
