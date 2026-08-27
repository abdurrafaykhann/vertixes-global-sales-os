import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { editClientReportContent } from "@/server/services/client-report";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const clientReport = await db.clientReport.findUnique({
    where: { id },
    include: { versions: { orderBy: { versionNumber: "desc" } }, publishedVersion: true },
  });
  if (!clientReport) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ clientReport });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = await req.json();

  try {
    const version = await editClientReportContent(id, body);
    return NextResponse.json({ version });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not save edit." },
      { status: 400 },
    );
  }
}
