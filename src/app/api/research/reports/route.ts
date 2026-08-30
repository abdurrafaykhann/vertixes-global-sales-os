import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { listResearchReports } from "@/server/services/research-retrieval";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const reports = await listResearchReports();
  return NextResponse.json({ reports });
}
