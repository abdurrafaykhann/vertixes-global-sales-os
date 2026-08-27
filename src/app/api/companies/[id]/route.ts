import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getCompany } from "@/server/services/companies";
import { getCompanyTimeline } from "@/server/services/activity";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const company = await getCompany(id);
  if (!company) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const timeline = await getCompanyTimeline(id);
  return NextResponse.json({ company, timeline });
}
