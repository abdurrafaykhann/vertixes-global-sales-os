import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { createImportSchema } from "@/lib/validation/import";
import { createImportBatch, listImportBatches } from "@/server/services/import-batches";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const batches = await listImportBatches();
  return NextResponse.json({ batches });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = createImportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const batch = await createImportBatch({ ...parsed.data, createdById: session.user.id });
  return NextResponse.json({ batch }, { status: 202 });
}
