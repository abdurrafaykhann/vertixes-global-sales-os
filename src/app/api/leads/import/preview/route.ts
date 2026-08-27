import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { parseCsv, MAX_CSV_BYTES } from "@/server/services/csv-import";
import { suggestColumnMapping } from "@/lib/csv-import/fields";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
  }

  if (!file.name.toLowerCase().endsWith(".csv")) {
    return NextResponse.json({ error: "Only .csv files are accepted." }, { status: 400 });
  }
  if (file.size > MAX_CSV_BYTES) {
    return NextResponse.json(
      { error: `File is too large (max ${Math.round(MAX_CSV_BYTES / 1024 / 1024)}MB).` },
      { status: 400 },
    );
  }

  const csvText = await file.text();
  const { headers, rows, truncated } = parseCsv(csvText);

  if (headers.length === 0) {
    return NextResponse.json({ error: "No columns detected in this CSV." }, { status: 400 });
  }

  return NextResponse.json({
    fileName: file.name,
    csvText,
    totalRows: rows.length,
    truncated,
    headers,
    sampleRows: rows.slice(0, 8),
    suggestedMapping: suggestColumnMapping(headers),
  });
}
