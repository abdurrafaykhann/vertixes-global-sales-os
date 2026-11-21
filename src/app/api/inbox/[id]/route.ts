import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/server/auth";
import { attributeMail, ignoreMail, InboxActionError } from "@/server/services/inbox/manage";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("attribute"), outreachId: z.string().min(1) }),
  z.object({ action: z.literal("ignore") }),
]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose attach or ignore." }, { status: 422 });

  try {
    if (parsed.data.action === "attribute") await attributeMail(id, parsed.data.outreachId, session.user.id);
    else await ignoreMail(id, session.user.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof InboxActionError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error("Inbox action failed:", err);
    // The message is stored either way; a processing failure (e.g. the AI service) is retried by the next sync.
    return NextResponse.json({ error: err instanceof Error ? err.message : "That didn't work." }, { status: 400 });
  }
}
