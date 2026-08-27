import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { contactInputSchema } from "@/lib/validation/crm";
import { createContact } from "@/server/services/companies";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = contactInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const contact = await createContact(parsed.data);
  return NextResponse.json({ contact }, { status: 201 });
}
