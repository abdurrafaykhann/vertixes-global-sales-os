import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { parseCsv, MAX_CSV_BYTES } from "@/server/services/csv-import";
import { suggestColumnMapping } from "@/lib/csv-import/fields";
import { createImportBatch } from "@/server/services/import-batches";

/**
 * The chat's one-shot CSV path: no manual column-mapping step. Columns
 * are auto-detected the same way the full Import Wizard suggests them;
 * if Company Name isn't confidently detected we refuse and point the
 * user at the wizard rather than guessing wrong and silently mis-importing
 * rows. Always starts with autoPipeline on — this is the whole point of
 * uploading a CSV in the chat instead of the wizard: qualify → research →
 * draft outreach for every row without further manual steps.
 */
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

  if (headers.length === 0 || rows.length === 0) {
    return NextResponse.json({ error: "No rows detected in this CSV." }, { status: 400 });
  }

  const mapping = suggestColumnMapping(headers);
  if (!mapping.companyName) {
    return NextResponse.json(
      {
        error:
          "I couldn't confidently detect a Company Name column in this file, so I won't guess. Use the full CSV Import page to map columns by hand, then re-run this.",
      },
      { status: 400 },
    );
  }

  const batch = await createImportBatch({
    name: file.name.replace(/\.csv$/i, ""),
    fileName: file.name,
    csvText,
    columnMapping: mapping,
    duplicateStrategy: "skip",
    createdById: session.user.id,
    autoPipeline: true,
  });

  return NextResponse.json({
    batch,
    totalRows: rows.length,
    truncated,
    mappedFields: Object.keys(mapping),
  });
}
