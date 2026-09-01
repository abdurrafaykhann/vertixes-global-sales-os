import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { listBackgroundJobs } from "@/server/services/background-jobs";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const jobs = await listBackgroundJobs();
  return NextResponse.json({ jobs });
}
