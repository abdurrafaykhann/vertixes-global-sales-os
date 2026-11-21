import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { buildReportCsv, REPORT_NAMES, type ReportName } from "@/server/services/reports/export";
import { RangeError, resolveRange } from "@/server/services/reports/range";

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { name } = await params;
  if (!(REPORT_NAMES as readonly string[]).includes(name)) return NextResponse.json({ error: "Unknown report." }, { status: 404 });

  const q = new URL(req.url).searchParams;
  try {
    const range = resolveRange({ preset: q.get("preset"), from: q.get("from"), to: q.get("to") });
    const { filename, csv } = await buildReportCsv(name as ReportName, range);
    return new NextResponse(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" },
    });
  } catch (err) {
    if (err instanceof RangeError) return NextResponse.json({ error: err.message }, { status: 422 });
    console.error("Report export failed:", err);
    return NextResponse.json({ error: "The report couldn't be built." }, { status: 500 });
  }
}
