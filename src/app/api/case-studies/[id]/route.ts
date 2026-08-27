import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getCaseStudy } from "@/server/services/case-studies";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const caseStudy = await getCaseStudy(id);
  if (!caseStudy) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ caseStudy });
}
