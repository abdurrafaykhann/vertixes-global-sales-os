import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { z } from "zod";
import { approveAndSendResponse } from "@/server/services/conversations";
import { EmailProviderNotConfiguredError } from "@/server/providers/email-provider";

const approveSchema = z.object({ body: z.string().min(1).optional() });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const parsed = approveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const message = await approveAndSendResponse(id, session.user.id, parsed.data.body);
    return NextResponse.json({ message });
  } catch (err) {
    if (err instanceof EmailProviderNotConfiguredError) {
      return NextResponse.json({ error: err.message, blocked: "email_not_configured" }, { status: 409 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to send response." },
      { status: 400 },
    );
  }
}
