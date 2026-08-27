import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { revokeClientReport } from "@/server/services/client-report";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  try {
    const clientReport = await revokeClientReport(id);
    return NextResponse.json({ clientReport });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not revoke report." },
      { status: 400 },
    );
  }
}
