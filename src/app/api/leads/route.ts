import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { leadCreateSchema, LEAD_STATUSES } from "@/lib/validation/crm";
import { createLeadWithCompany, listLeads } from "@/server/services/leads";
import { listLeadsPage } from "@/server/services/crm/lead-pages";
import type { LeadStatus, ContactSeniority, WebsiteOpportunityTier } from "@prisma/client";

const CONTACT_SENIORITIES = ["DECISION_MAKER", "TEAM_MEMBER", "UNKNOWN"] as const;
const WEBSITE_OPPORTUNITY_TIERS = ["NONE", "LOW", "MEDIUM", "HIGH"] as const;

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
  const minLeadScoreParam = url.searchParams.get("minLeadScore");
  const minLeadScore =
    minLeadScoreParam && !Number.isNaN(Number(minLeadScoreParam)) ? Number(minLeadScoreParam) : undefined;
  const contactSeniorityParam = url.searchParams.get("contactSeniority") ?? undefined;
  const contactSeniority =
    contactSeniorityParam && (CONTACT_SENIORITIES as readonly string[]).includes(contactSeniorityParam)
      ? (contactSeniorityParam as ContactSeniority)
      : undefined;
  const hasLinkedIn = url.searchParams.get("hasLinkedIn") === "true" ? true : undefined;
  const websiteOpportunityTierParam = url.searchParams.get("websiteOpportunityTier") ?? undefined;
  const websiteOpportunityTier =
    websiteOpportunityTierParam &&
    (WEBSITE_OPPORTUNITY_TIERS as readonly string[]).includes(websiteOpportunityTierParam)
      ? (websiteOpportunityTierParam as WebsiteOpportunityTier)
      : undefined;
  const industry = url.searchParams.get("industry") ?? undefined;

  const status =
    statusParam && (LEAD_STATUSES as readonly string[]).includes(statusParam)
      ? (statusParam as LeadStatus)
      : undefined;

  const filters = { search, status, campaignId, minLeadScore, contactSeniority, hasLinkedIn, websiteOpportunityTier, industry, sortBy, sortDir };

  // Paged mode (what the leads screen uses): a cursor keeps each page fast and stable however many leads there are.
  const limitParam = url.searchParams.get("limit");
  if (limitParam) {
    const page = await listLeadsPage({
      ...filters,
      ownerId: url.searchParams.get("ownerId") ?? undefined,
      cursor: url.searchParams.get("cursor"),
      limit: Number(limitParam),
    });
    return NextResponse.json({ leads: page.items, nextCursor: page.nextCursor, total: page.total });
  }

  const leads = await listLeads(filters);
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
