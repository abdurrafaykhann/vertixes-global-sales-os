import { NextResponse } from "next/server";
import { after } from "next/server";
import { auth } from "@/server/auth";
import { leadQualifyRequestSchema } from "@/lib/validation/lead-qualification";
import { qualifyLead } from "@/server/services/lead-qualification";

// The AI call this schedules via after() runs within this invocation's
// budget — the platform default (as low as 10s) isn't enough headroom.
export const maxDuration = 60;

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = leadQualifyRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  after(async () => {
    try {
      await qualifyLead(parsed.data.leadId);
    } catch (err) {
      console.error(`Lead qualification failed for ${parsed.data.leadId}:`, err);
    }
  });

  return NextResponse.json({ queued: true }, { status: 202 });
}
