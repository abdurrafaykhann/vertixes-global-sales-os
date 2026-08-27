import { NextResponse } from "next/server";
import { auth } from "@/server/auth";

const TEMPLATE_HEADERS = [
  "company_name",
  "website",
  "industry",
  "location",
  "company_size",
  "contact_name",
  "job_title",
  "email",
  "phone",
  "linkedin",
  "source",
  "notes",
];

const EXAMPLE_ROW = [
  "Acme Construction LLC",
  "https://acmeconstruction.example",
  "Construction",
  "Dubai, UAE",
  "10-50",
  "Jane Doe",
  "Operations Manager",
  "jane@acmeconstruction.example",
  "+971 50 000 0000",
  "https://linkedin.com/in/janedoe",
  "Trade show 2026",
  "Met at Buildex, interested in automation",
];

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const csv = [TEMPLATE_HEADERS.join(","), EXAMPLE_ROW.map((v) => `"${v}"`).join(",")].join("\n");

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="vertixes-lead-import-template.csv"',
    },
  });
}
