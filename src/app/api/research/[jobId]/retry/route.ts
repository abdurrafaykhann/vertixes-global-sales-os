import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { retryResearch } from "@/server/services/research-launch";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { jobId } = await params;
  try {
    const job = await retryResearch(jobId);
    return NextResponse.json({ job }, { status: 202 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not retry research." },
      { status: 400 },
    );
  }
}
