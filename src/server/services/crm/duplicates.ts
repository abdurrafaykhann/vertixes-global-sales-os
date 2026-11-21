import { db } from "@/server/db";
import { normalizeDomain } from "@/lib/normalize";

/**
 * Duplicate detection. Companies are grouped by an exact shared website domain or an exact shared normalised
 * name (case, punctuation and legal suffixes like "Ltd" ignored). It only ever SUGGESTS: merging is a
 * separate, deliberate action, and fuzzy "looks similar" matches are deliberately not used because merging
 * the wrong two companies is far worse than missing a duplicate.
 */

const SUFFIXES = new Set(["ltd", "limited", "llc", "inc", "incorporated", "plc", "co", "company", "corp", "corporation", "gmbh", "pty", "llp", "lp", "the"]);

export function normalizeCompanyName(name: string): string {
  const words = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w && !SUFFIXES.has(w));
  return words.join(" ");
}

export interface DuplicateCandidate {
  id: string;
  name: string;
  domain: string | null;
  createdAt: Date;
  isDemo: boolean;
  leads: number;
  contacts: number;
}

export interface DuplicateGroup {
  key: string;
  reason: "domain" | "name";
  /** Oldest first: the oldest is suggested as the one to keep. */
  companies: DuplicateCandidate[];
}

/** Groups companies sharing a domain, then (among those not already grouped) a normalised name. Pure. */
export function groupDuplicates(companies: DuplicateCandidate[]): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];
  const used = new Set<string>();
  const sortOldest = (xs: DuplicateCandidate[]) => [...xs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));

  const collect = (reason: DuplicateGroup["reason"], keyOf: (c: DuplicateCandidate) => string | null) => {
    const byKey = new Map<string, DuplicateCandidate[]>();
    for (const c of companies) {
      if (used.has(c.id)) continue;
      const k = keyOf(c);
      if (k) byKey.set(k, [...(byKey.get(k) ?? []), c]);
    }
    for (const [key, list] of byKey) {
      if (list.length < 2) continue;
      list.forEach((c) => used.add(c.id));
      groups.push({ key, reason, companies: sortOldest(list) });
    }
  };
  collect("domain", (c) => normalizeDomain(c.domain));
  collect("name", (c) => {
    const n = normalizeCompanyName(c.name);
    return n.length >= 3 ? n : null;
  });
  return groups;
}

export async function findDuplicateGroups(limit = 100): Promise<DuplicateGroup[]> {
  const rows = await db.company.findMany({
    select: { id: true, name: true, domain: true, createdAt: true, isDemo: true, _count: { select: { leads: true, contacts: true } } },
  });
  const candidates: DuplicateCandidate[] = rows.map((r) => ({ id: r.id, name: r.name, domain: r.domain, createdAt: r.createdAt, isDemo: r.isDemo, leads: r._count.leads, contacts: r._count.contacts }));
  return groupDuplicates(candidates).slice(0, limit);
}
