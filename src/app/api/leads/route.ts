import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { leadCreateSchema, LEAD_STATUSES } from "@/lib/validation/crm";
import { createLeadWithCompany, listLeads } from "@/server/services/leads";
import type { LeadStatus } from "@prisma/client";

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const search = url.searchParams.get("search") ?? undefined;
  const statusParam = url.searchParams.get("status") ?? undefined;
  const campaignId = url.searchParams.get("campaignId") ?? undefined;
  const sortBy = (url.searchParams.get("sortBy") ?? undefined) as
    | "createdAt"
    | "leadScore"
    | "aiOpportunityScore"
    | "websiteScore"
    | undefined;
  const sortDir = (url.searchParams.get("sortDir") ?? undefined) as "asc" | "desc" | undefined;

  const status =
    statusParam && (LEAD_STATUSES as readonly string[]).includes(statusParam)
      ? (statusParam as LeadStatus)
      : undefined;

  const leads = await listLeads({ search, status, campaignId, sortBy, sortDir });
  return NextResponse.json({ leads });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = leadCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const lead = await createLeadWithCompany(parsed.data);
  return NextResponse.json({ lead }, { status: 201 });
}
