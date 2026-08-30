import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { startWebsiteConceptSchema } from "@/lib/validation/website-concept";
import {
  startWebsiteConceptGeneration,
  listWebsiteConceptsForLead,
  listWebsiteConcepts,
  previewUrlFor,
} from "@/server/services/website-concept";

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const leadId = url.searchParams.get("leadId");

  const concepts = leadId ? await listWebsiteConceptsForLead(leadId) : await listWebsiteConcepts();
  return NextResponse.json({
    concepts: concepts.map((c) => ({ ...c, previewUrl: previewUrlFor(c.previewToken) })),
  });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = startWebsiteConceptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const concept = await startWebsiteConceptGeneration(parsed.data.leadId);
    return NextResponse.json(
      { concept: { ...concept, previewUrl: previewUrlFor(concept.previewToken) } },
      { status: 202 },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not start website concept generation." },
      { status: 400 },
    );
  }
}
