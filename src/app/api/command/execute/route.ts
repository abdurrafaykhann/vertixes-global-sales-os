import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { executeCommandRequestSchema } from "@/lib/validation/command";
import { executeCommand } from "@/server/services/command-center";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = executeCommandRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const result = await executeCommand(parsed.data.action, parsed.data.leadIds, session.user.id);
  return NextResponse.json(result);
}
