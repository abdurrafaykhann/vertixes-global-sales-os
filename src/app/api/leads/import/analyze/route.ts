import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { analyzeImportSchema } from "@/lib/validation/import";
import { analyzeImport } from "@/server/services/import-batches";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = analyzeImportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const analysis = await analyzeImport(parsed.data.csvText, parsed.data.columnMapping);
  return NextResponse.json({ analysis });
}
