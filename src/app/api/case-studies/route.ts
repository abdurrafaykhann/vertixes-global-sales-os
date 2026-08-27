import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { caseStudyInputSchema } from "@/lib/validation/agents";
import { createCaseStudy, listCaseStudies } from "@/server/services/case-studies";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const caseStudies = await listCaseStudies();
  return NextResponse.json({ caseStudies });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = caseStudyInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const caseStudy = await createCaseStudy(parsed.data);
  return NextResponse.json({ caseStudy }, { status: 201 });
}
