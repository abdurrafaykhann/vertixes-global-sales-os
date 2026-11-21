import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/server/db";
import { CrmError } from "./tasks-notes";

/**
 * Saved views: a named set of lead filters and sort that can be re-applied in one click. Private by default;
 * a person can share one with everyone. The stored query is validated on the way in and on the way out, so a
 * stale or hand-edited row can never break the lead list.
 */

export const viewQuerySchema = z.object({
  search: z.string().max(200).optional(),
  status: z.string().max(40).optional(),
  industry: z.string().max(120).optional(),
  minLeadScore: z.number().int().min(0).max(100).optional(),
  contactSeniority: z.enum(["DECISION_MAKER", "TEAM_MEMBER", "UNKNOWN"]).optional(),
  hasLinkedIn: z.boolean().optional(),
  websiteOpportunityTier: z.enum(["NONE", "LOW", "MEDIUM", "HIGH"]).optional(),
  ownerId: z.string().max(60).optional(),
  campaignId: z.string().max(60).optional(),
  sortBy: z.enum(["createdAt", "leadScore", "aiOpportunityScore", "websiteScore"]).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
});
export type ViewQuery = z.infer<typeof viewQuerySchema>;

export const MAX_VIEWS_PER_USER = 50;

export async function saveView(input: { name: string; query: unknown; shared?: boolean }, userId: string) {
  const name = input.name.trim();
  if (!name) throw new CrmError("Give the view a name.");
  if (name.length > 80) throw new CrmError("A view name can be at most 80 characters.");
  const parsed = viewQuerySchema.safeParse(input.query);
  if (!parsed.success) throw new CrmError("That set of filters isn't valid.");
  if ((await db.savedView.count({ where: { ownerId: userId } })) >= MAX_VIEWS_PER_USER) throw new CrmError(`You can keep at most ${MAX_VIEWS_PER_USER} views. Delete one first.`);
  return db.savedView.create({ data: { name, entity: "lead", query: parsed.data as Prisma.InputJsonValue, ownerId: userId, shared: Boolean(input.shared) } });
}

/** The caller's own views plus everyone's shared ones. Rows whose stored query no longer validates are dropped. */
export async function listViews(userId: string) {
  const rows = await db.savedView.findMany({ where: { entity: "lead", OR: [{ ownerId: userId }, { shared: true }] }, orderBy: [{ name: "asc" }], include: { owner: { select: { id: true, name: true } } } });
  return rows.flatMap((r) => {
    const q = viewQuerySchema.safeParse(r.query);
    return q.success ? [{ id: r.id, name: r.name, shared: r.shared, mine: r.ownerId === userId, ownerName: r.owner?.name ?? null, query: q.data }] : [];
  });
}

/** Only the owner can delete a view (so nobody can remove a shared view that isn't theirs). */
export async function deleteView(id: string, userId: string) {
  const res = await db.savedView.deleteMany({ where: { id, ownerId: userId } });
  if (res.count === 0) throw new CrmError("That view wasn't found, or it isn't yours to delete.");
}
