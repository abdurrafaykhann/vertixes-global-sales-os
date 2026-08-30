import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { outreachEditSchema } from "@/lib/validation/outreach";
import { updateOutreachDraft, OutreachQualityError } from "@/server/services/outreach";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = await req.json();
  const parsed = outreachEditSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const outreach = await updateOutreachDraft(id, parsed.data);
    return NextResponse.json({ outreach });
  } catch (err) {
    if (err instanceof OutreachQualityError) {
      return NextResponse.json({ error: err.message, quality: err.quality }, { status: 422 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update outreach draft." },
      { status: 400 },
    );
  }
}
