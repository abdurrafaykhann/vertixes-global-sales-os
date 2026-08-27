import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { publishClientReport } from "@/server/services/client-report";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  try {
    const clientReport = await publishClientReport(id);
    return NextResponse.json({ clientReport });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not publish report." },
      { status: 400 },
    );
  }
}
