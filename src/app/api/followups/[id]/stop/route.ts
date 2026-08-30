import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { z } from "zod";
import { stopFollowUp } from "@/server/services/outreach";

const stopSchema = z.object({ reason: z.string().min(1).default("Manually stopped.") });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const parsed = stopSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const followUp = await stopFollowUp(id, parsed.data.reason);
  return NextResponse.json({ followUp });
}
