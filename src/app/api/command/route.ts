import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { parseCommandRequestSchema } from "@/lib/validation/command";
import { parseCommand, resolveMatchingLeads } from "@/server/services/command-center";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = parseCommandRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const result = await parseCommand(parsed.data.instruction);

    if (result.action === "unsupported") {
      return NextResponse.json({ result, matches: [] });
    }

    const leads = await resolveMatchingLeads(result.filters);
    const matches = leads.map((l) => ({ id: l.id, companyName: l.company.name, status: l.status }));

    return NextResponse.json({ result, matches });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not parse command." },
      { status: 400 },
    );
  }
}
