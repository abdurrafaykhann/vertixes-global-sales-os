import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { outreachRejectSchema } from "@/lib/validation/outreach";
import { rejectOutreachDraft } from "@/server/services/outreach";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = await req.json();
  const parsed = outreachRejectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const outreach = await rejectOutreachDraft(id, parsed.data.reason);
  return NextResponse.json({ outreach });
}
