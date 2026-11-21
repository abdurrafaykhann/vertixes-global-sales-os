import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { createEmailAccountSchema } from "@/lib/validation/email-accounts";
import { listEmailAccounts, createEmailAccount, maskAccountForNonAdmin } from "@/server/services/email-accounts";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const accounts = await listEmailAccounts();
  return NextResponse.json({ accounts: session.user.role === "ADMIN" ? accounts : accounts.map(maskAccountForNonAdmin) });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = createEmailAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const account = await createEmailAccount(parsed.data);
    return NextResponse.json({ account }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not add this inbox." },
      { status: 400 },
    );
  }
}
