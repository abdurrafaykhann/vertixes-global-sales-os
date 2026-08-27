import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/server/auth";
import { createClientReport } from "@/server/services/client-report";

const createSchema = z.object({ companyId: z.string().min(1) });

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const result = await createClientReport(parsed.data.companyId);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not generate client report." },
      { status: 400 },
    );
  }
}
