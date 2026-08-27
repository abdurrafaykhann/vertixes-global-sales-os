import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getImportBatch } from "@/server/services/import-batches";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ batchId: string }> },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { batchId } = await params;
  const batch = await getImportBatch(batchId);
  if (!batch) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // rawCsv can be large and isn't needed by the status/results UI.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- intentionally dropping this field
  const { rawCsv, ...safeBatch } = batch;
  return NextResponse.json({ batch: safeBatch });
}
