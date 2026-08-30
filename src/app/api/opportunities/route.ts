import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { listOpportunities } from "@/server/services/opportunity-engine";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const opportunities = await listOpportunities();
  return NextResponse.json({ opportunities });
}
