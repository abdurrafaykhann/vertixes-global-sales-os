import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { previewUrlFor } from "@/server/services/website-concept";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const concept = await db.websiteConcept.findUnique({ where: { id } });
  if (!concept) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ concept: { ...concept, previewUrl: previewUrlFor(concept.previewToken) } });
}
