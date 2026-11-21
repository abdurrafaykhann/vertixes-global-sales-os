import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";

export const AUDIT_PAGE_SIZE = 50;

export interface AuditFilter {
  action?: string;
  entityType?: string;
  userId?: string;
  from?: Date;
  /** Exclusive. */
  to?: Date;
}

/** Newest first, in pages. The cursor is the id of the last row seen; ordering is (createdAt, id) so it is stable. */
export async function listAudit(filter: AuditFilter, cursor?: string | null, limit = AUDIT_PAGE_SIZE) {
  const size = Math.min(limit, 200);
  const where: Prisma.AuditLogWhereInput = {
    ...(filter.action ? { action: { contains: filter.action, mode: "insensitive" } } : {}),
    ...(filter.entityType ? { entityType: filter.entityType } : {}),
    ...(filter.userId ? { userId: filter.userId } : {}),
    ...(filter.from || filter.to ? { createdAt: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lt: filter.to } : {}) } } : {}),
  };
  const rows = await db.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: size + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: { user: { select: { name: true, email: true } } },
  });
  const page = rows.slice(0, size);
  return { rows: page, nextCursor: rows.length > size ? page[page.length - 1].id : null };
}

export async function auditFacets() {
  const [actions, entities] = await Promise.all([
    db.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" }, take: 200 }),
    db.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true }, orderBy: { entityType: "asc" }, take: 100 }),
  ]);
  return { actions: actions.map((a) => a.action), entityTypes: entities.map((e) => e.entityType) };
}
