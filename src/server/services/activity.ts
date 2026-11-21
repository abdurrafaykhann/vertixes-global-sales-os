import { db } from "@/server/db";
import type { ActivityType, Prisma } from "@prisma/client";

export async function logActivity(input: {
  companyId?: string;
  leadId?: string;
  type: ActivityType;
  message: string;
  metadata?: Prisma.InputJsonValue;
  /** The person who did it; omit for automated activity. */
  actorUserId?: string | null;
}) {
  return db.activity.create({
    data: {
      companyId: input.companyId,
      leadId: input.leadId,
      type: input.type,
      message: input.message,
      metadata: input.metadata,
      actorUserId: input.actorUserId ?? null,
    },
  });
}

export async function getCompanyTimeline(companyId: string) {
  return db.activity.findMany({
    where: { companyId },
    orderBy: { createdAt: "desc" },
  });
}

export interface ActivityFeedFilters {
  type?: ActivityType;
  search?: string;
  cursor?: string;
}

/** Global feed for the /activity page — every Activity across every company, newest first, cursor-paginated. */
export async function listActivityFeed(filters: ActivityFeedFilters) {
  const PAGE_SIZE = 50;
  const items = await db.activity.findMany({
    where: {
      type: filters.type,
      ...(filters.search
        ? {
            OR: [
              { message: { contains: filters.search, mode: "insensitive" } },
              { company: { name: { contains: filters.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    include: { company: true },
    orderBy: { createdAt: "desc" },
    take: PAGE_SIZE + 1,
    ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
  });

  const hasMore = items.length > PAGE_SIZE;
  const page = hasMore ? items.slice(0, PAGE_SIZE) : items;
  return { items: page, nextCursor: hasMore ? page[page.length - 1].id : null };
}
