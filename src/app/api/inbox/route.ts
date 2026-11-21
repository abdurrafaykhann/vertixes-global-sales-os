import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { listInbox, type InboxView } from "@/server/services/inbox/manage";

const VIEWS: InboxView[] = ["all", "unmatched", "bounces", "auto"];

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const v = new URL(req.url).searchParams.get("view") as InboxView | null;
  return NextResponse.json(await listInbox(v && VIEWS.includes(v) ? v : "all"));
}
