import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { approveAndSendOutreach, OutreachQualityError } from "@/server/services/outreach";
import { EmailProviderNotConfiguredError } from "@/server/providers/email-provider";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;

  try {
    const outreach = await approveAndSendOutreach(id, session.user.id);
    return NextResponse.json({ outreach });
  } catch (err) {
    if (err instanceof OutreachQualityError) {
      return NextResponse.json({ error: err.message, quality: err.quality }, { status: 422 });
    }
    if (err instanceof EmailProviderNotConfiguredError) {
      return NextResponse.json({ error: err.message, blocked: "email_not_configured" }, { status: 409 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to approve/send outreach." },
      { status: 400 },
    );
  }
}
