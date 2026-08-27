import { db } from "@/server/db";
import type { ActivityType, Prisma } from "@prisma/client";

export async function logActivity(input: {
  companyId?: string;
  leadId?: string;
  type: ActivityType;
  message: string;
  metadata?: Prisma.InputJsonValue;
}) {
  return db.activity.create({
    data: {
      companyId: input.companyId,
      leadId: input.leadId,
      type: input.type,
      message: input.message,
      metadata: input.metadata,
    },
  });
}

export async function getCompanyTimeline(companyId: string) {
  return db.activity.findMany({
    where: { companyId },
    orderBy: { createdAt: "desc" },
  });
}
