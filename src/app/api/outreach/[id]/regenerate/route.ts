import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { generateOutreachDraft, OutreachQualityError, OutreachQcRejectedError } from "@/server/services/outreach";

// generateOutreachDraft runs the strategist, variant generation, and QC
// sequentially (several AI calls) and is awaited directly here — the
// platform default (as low as 10s) isn't enough headroom for that.
export const maxDuration = 60;

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const existing = await db.outreach.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    const outreach = await generateOutreachDraft(existing.opportunityId);
    return NextResponse.json({ outreach });
  } catch (err) {
    if (err instanceof OutreachQualityError) {
      return NextResponse.json({ error: err.message, quality: err.quality }, { status: 422 });
    }
    if (err instanceof OutreachQcRejectedError) {
      return NextResponse.json({ error: err.message, qc: err.qc }, { status: 422 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to regenerate outreach draft." },
      { status: 400 },
    );
  }
}
