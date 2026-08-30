import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getOverviewSnapshot } from "@/server/services/overview";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const snapshot = await getOverviewSnapshot();
  return NextResponse.json(snapshot);
}
