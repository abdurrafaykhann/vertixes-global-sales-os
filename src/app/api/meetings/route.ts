import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { createMeetingSchema } from "@/lib/validation/meetings";
import { listMeetings, createManualMeeting } from "@/server/services/meetings";
import { getCalBookingUrl } from "@/server/services/cal-integration";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [meetings] = await Promise.all([listMeetings()]);
  return NextResponse.json({ meetings, calBookingUrl: getCalBookingUrl() });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = createMeetingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const meeting = await createManualMeeting(parsed.data);
    return NextResponse.json({ meeting }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not create meeting." },
      { status: 400 },
    );
  }
}
