import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { z } from "zod";
import { generateOutreachDraft, listOutreach, OutreachQualityError, OutreachQcRejectedError } from "@/server/services/outreach";

// generateOutreachDraft runs the strategist, variant generation, and QC
// sequentially (several AI calls) and is awaited directly here — the
// platform default (as low as 10s) isn't enough headroom for that.
export const maxDuration = 60;

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const outreach = await listOutreach();
  return NextResponse.json({ outreach });
}

const createSchema = z.object({ opportunityId: z.string().min(1) });

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const outreach = await generateOutreachDraft(parsed.data.opportunityId);
    return NextResponse.json({ outreach }, { status: 201 });
  } catch (err) {
    if (err instanceof OutreachQualityError) {
      return NextResponse.json({ error: err.message, quality: err.quality }, { status: 422 });
    }
    if (err instanceof OutreachQcRejectedError) {
      return NextResponse.json({ error: err.message, qc: err.qc }, { status: 422 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate outreach draft." },
      { status: 400 },
    );
  }
}
