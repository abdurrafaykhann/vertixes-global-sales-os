import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { agentInputSchema } from "@/lib/validation/agents";
import { createAgent, getAgentBySlug, listAgents } from "@/server/services/agents";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const agents = await listAgents();
  return NextResponse.json({ agents });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = agentInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const existing = await getAgentBySlug(parsed.data.slug);
  if (existing) {
    return NextResponse.json({ error: "An agent with this slug already exists." }, { status: 409 });
  }

  const agent = await createAgent(parsed.data);
  return NextResponse.json({ agent }, { status: 201 });
}
