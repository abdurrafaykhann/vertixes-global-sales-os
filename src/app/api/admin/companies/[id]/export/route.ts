import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { AdminError, assertAdmin } from "@/server/services/admin/guard";
import { exportCompanyData } from "@/server/services/admin/data-rights";

/** Everything held about a company and the people at it, as a JSON download. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  try {
    await assertAdmin(session.user.id);
    const data = await exportCompanyData(id, session.user.id);
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="vertixes-company-${id}-export.json"`, "Cache-Control": "no-store" },
    });
  } catch (err) {
    if (err instanceof AdminError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("Company export failed:", err);
    return NextResponse.json({ error: "The export couldn't be built." }, { status: 500 });
  }
}
