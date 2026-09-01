import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { parseCommandRequestSchema } from "@/lib/validation/command";
import { parseCommand, resolveMatchingLeads } from "@/server/services/command-center";

const ACTION_VERBS: Record<string, string> = {
  research: "run business research on",
  qualify: "run AI qualification scoring on",
  delete: "permanently delete",
  auto_pipeline: "run the full qualify → research → draft-outreach pipeline on",
};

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
      return NextResponse.json({
        reply: result.explanation,
        action: null,
        matches: [],
      });
    }

    const leads = await resolveMatchingLeads(result.filters);
    const matches = leads.map((l) => ({ id: l.id, companyName: l.company.name, status: l.status }));

    const verb = ACTION_VERBS[result.action] ?? result.action;
    const reply =
      matches.length === 0
        ? `${result.explanation} I didn't find any leads matching that filter, so there's nothing to run.`
        : `${result.explanation} I found ${matches.length} lead${matches.length === 1 ? "" : "s"} matching that — confirm below and I'll ${verb} ${matches.length === 1 ? "it" : "them"}.`;

    return NextResponse.json({ reply, action: result.action, matches });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not understand that instruction." },
      { status: 400 },
    );
  }
}
