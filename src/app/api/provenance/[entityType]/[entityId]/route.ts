import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getFacts } from "@/server/services/provenance";

// Where each field of a Contact/Company came from and how far it can be trusted.
export async function GET(_req: Request, { params }: { params: Promise<{ entityType: string; entityId: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { entityType, entityId } = await params;
  const type = entityType.toLowerCase() === "contact" ? "Contact" : entityType.toLowerCase() === "company" ? "Company" : null;
  if (!type) return NextResponse.json({ error: "entityType must be 'contact' or 'company'" }, { status: 400 });

  return NextResponse.json({ entityType: type, entityId, facts: await getFacts(type, entityId) });
}
