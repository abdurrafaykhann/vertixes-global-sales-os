import { db } from "@/server/db";

export interface SearchResult {
  type: "lead" | "agent" | "case_study" | "campaign";
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
}

const MAX_PER_TYPE = 5;

/**
 * Global search across the entity types that exist in the CRM/product
 * catalog — companies (via their Lead), Agents, Case Studies, and
 * Campaigns. Each match links straight to the real record; nothing is
 * ranked by relevance scoring, just a bounded set of substring matches
 * per type so the dropdown stays fast and predictable.
 */
export async function globalSearch(query: string): Promise<SearchResult[]> {
  const q = query.trim();
  if (!q) return [];

  const [leads, agents, caseStudies, campaigns] = await Promise.all([
    db.lead.findMany({
      where: {
        OR: [
          { company: { name: { contains: q, mode: "insensitive" } } },
          { company: { domain: { contains: q, mode: "insensitive" } } },
          { company: { contacts: { some: { name: { contains: q, mode: "insensitive" } } } } },
          { company: { contacts: { some: { email: { contains: q, mode: "insensitive" } } } } },
        ],
      },
      include: { company: true },
      take: MAX_PER_TYPE,
      orderBy: { createdAt: "desc" },
    }),
    db.agent.findMany({
      where: { name: { contains: q, mode: "insensitive" } },
      take: MAX_PER_TYPE,
    }),
    db.caseStudy.findMany({
      where: {
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { clientName: { contains: q, mode: "insensitive" } },
        ],
      },
      take: MAX_PER_TYPE,
    }),
    db.campaign.findMany({
      where: { name: { contains: q, mode: "insensitive" } },
      take: MAX_PER_TYPE,
    }),
  ]);

  const results: SearchResult[] = [];

  for (const lead of leads) {
    results.push({
      type: "lead",
      id: lead.id,
      title: lead.company.name,
      subtitle: [lead.company.industry, lead.company.location].filter(Boolean).join(" · ") || null,
      href: `/leads/${lead.id}`,
    });
  }
  for (const agent of agents) {
    // No per-agent detail route exists — Agent Inventory is a single
    // list+dialog page, so this links there rather than to a
    // fabricated /agents/[id] route that would 404.
    results.push({ type: "agent", id: agent.id, title: agent.name, subtitle: agent.category, href: `/agents` });
  }
  for (const cs of caseStudies) {
    results.push({
      type: "case_study",
      id: cs.id,
      title: cs.title,
      subtitle: cs.clientName,
      href: `/case-studies`,
    });
  }
  for (const c of campaigns) {
    results.push({
      type: "campaign",
      id: c.id,
      title: c.name,
      subtitle: `${c.industry} · ${c.location}`,
      href: `/leads?campaignId=${c.id}`,
    });
  }

  return results;
}
