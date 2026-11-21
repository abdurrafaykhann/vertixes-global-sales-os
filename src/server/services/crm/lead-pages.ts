import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { buildLeadFilter, type LeadListFilters } from "../leads";

/**
 * Cursor (keyset) pagination for the lead list.
 *
 * OFFSET paging gets slower the deeper you go and skips or repeats rows when leads are added while someone is
 * paging. A keyset cursor says "continue after THIS row" using the sort key plus the id as a tie-breaker, so
 * every page costs the same, and rows inserted or deleted mid-way can never cause a repeat or a skip of a row
 * that existed when paging began. Unscored leads always sort last, in either direction (as in the old list).
 */

export type LeadSortKey = "createdAt" | "leadScore" | "aiOpportunityScore" | "websiteScore";
export type SortDir = "asc" | "desc";

export interface LeadPageParams extends LeadListFilters {
  /** Opaque cursor from a previous page's `nextCursor`. */
  cursor?: string | null;
  limit?: number;
  ownerId?: string;
}

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

interface Cursor {
  /** Value of the sort key on the last row: ISO string for dates, a number, or null for an unscored lead. */
  v: string | number | null;
  id: string;
}

export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

export function decodeCursor(raw: string | null | undefined): Cursor | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<Cursor>;
    if (typeof c.id !== "string" || !(c.v === null || typeof c.v === "string" || typeof c.v === "number")) return null;
    return { v: c.v, id: c.id };
  } catch {
    return null;
  }
}

/** The "rows after this cursor" condition for the chosen sort. Pure, so every case is a table in a test. */
export function afterCursorWhere(sortBy: LeadSortKey, dir: SortDir, c: Cursor): Prisma.LeadWhereInput {
  const field = sortBy;
  const idCmp = dir === "desc" ? { lt: c.id } : { gt: c.id };
  // createdAt is never null, so there are no unscored rows to place.
  if (sortBy === "createdAt") {
    const t = new Date(String(c.v));
    const cmp = dir === "desc" ? { lt: t } : { gt: t };
    return { OR: [{ createdAt: cmp }, { createdAt: t, id: idCmp }] };
  }
  if (c.v === null) return { AND: [{ [field]: null }, { id: idCmp }] };
  const v = Number(c.v);
  const cmp = dir === "desc" ? { lt: v } : { gt: v };
  // Non-null values first (in sort direction), then every unscored lead.
  return { OR: [{ [field]: cmp }, { AND: [{ [field]: v }, { id: idCmp }] }, { [field]: null }] };
}

export function pageOrderBy(sortBy: LeadSortKey, dir: SortDir): Prisma.LeadOrderByWithRelationInput[] {
  const key: Prisma.LeadOrderByWithRelationInput = sortBy === "createdAt" ? { createdAt: dir } : { [sortBy]: { sort: dir, nulls: "last" } };
  return [key, { id: dir }];
}

const include = { company: { include: { contacts: true } }, campaign: true, owner: { select: { id: true, name: true } } } as const;

export async function listLeadsPage(params: LeadPageParams) {
  const sortBy: LeadSortKey = params.sortBy ?? "createdAt";
  const dir: SortDir = params.sortDir ?? "desc";
  const limit = Math.min(Math.max(Math.trunc(params.limit ?? DEFAULT_PAGE_SIZE), 1), MAX_PAGE_SIZE);
  const cursor = decodeCursor(params.cursor);

  const base: Prisma.LeadWhereInput = { ...buildLeadFilter(params), ...(params.ownerId ? { ownerId: params.ownerId === "none" ? null : params.ownerId } : {}) };
  const where: Prisma.LeadWhereInput = cursor ? { AND: [base, afterCursorWhere(sortBy, dir, cursor)] } : base;

  // One extra row tells us whether there is another page without a separate count.
  const rows = await db.lead.findMany({ where, orderBy: pageOrderBy(sortBy, dir), take: limit + 1, include });
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;

  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor({ id: last.id, v: sortBy === "createdAt" ? last.createdAt.toISOString() : (last[sortBy] as number | null) })
      : null;

  // The total is only worth computing once, on the first page.
  const total = cursor ? undefined : await db.lead.count({ where: base });
  return { items, nextCursor, total };
}
