import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { recordCtaClick } from "@/server/services/client-report";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const clientReport = await db.clientReport.findUnique({ where: { publicToken: token } });

  if (!clientReport || clientReport.status !== "PUBLISHED" || !clientReport.ctaUrl) {
    return NextResponse.redirect(new URL(`/report/${token}`, _req.url));
  }

  await recordCtaClick(clientReport.id);
  return NextResponse.redirect(clientReport.ctaUrl);
}
