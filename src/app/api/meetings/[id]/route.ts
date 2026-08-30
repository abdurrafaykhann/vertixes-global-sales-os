import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { updateMeetingStatusSchema } from "@/lib/validation/meetings";
import { updateMeetingStatus } from "@/server/services/meetings";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = await req.json();
  const parsed = updateMeetingStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const meeting = await updateMeetingStatus(id, parsed.data.status);
  return NextResponse.json({ meeting });
}
