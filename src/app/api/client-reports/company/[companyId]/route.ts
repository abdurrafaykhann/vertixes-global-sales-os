import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getClientReportForCompany } from "@/server/services/client-report";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ companyId: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { companyId } = await params;
  const result = await getClientReportForCompany(companyId);
  return NextResponse.json(result ?? { clientReport: null, analytics: null });
}
