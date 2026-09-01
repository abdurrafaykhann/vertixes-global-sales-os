import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { cancelBackgroundJob } from "@/server/services/background-jobs";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const job = await cancelBackgroundJob(id);
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  return NextResponse.json({ job });
}
