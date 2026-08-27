import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { companyInputSchema } from "@/lib/validation/crm";
import { createCompany, listCompanies } from "@/server/services/companies";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const companies = await listCompanies();
  return NextResponse.json({ companies });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = companyInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const company = await createCompany(parsed.data);
  return NextResponse.json({ company }, { status: 201 });
}
