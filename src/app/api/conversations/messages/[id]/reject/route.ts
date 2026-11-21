import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/server/auth";
import { rejectResponse } from "@/server/services/conversations";

const schema = z.object({ reason: z.string().max(500).optional() });

/** Dismiss an AI-drafted reply instead of sending it. Recorded as feedback. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    await rejectResponse(id, session.user.id, parsed.data.reason);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Could not dismiss the draft." }, { status: 400 });
  }
}
