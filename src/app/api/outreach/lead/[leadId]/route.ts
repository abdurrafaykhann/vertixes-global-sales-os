import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { db } from "@/server/db";

export async function GET(_req: Request, { params }: { params: Promise<{ leadId: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { leadId } = await params;

  const opportunity = await db.opportunity.findFirst({
    where: { leadId },
    orderBy: { createdAt: "desc" },
  });

  const outreach = opportunity
    ? await db.outreach.findUnique({
        where: { opportunityId: opportunity.id },
        include: {
          contact: true,
          followUps: { orderBy: { sequenceStep: "asc" } },
          strategy: true,
          variants: { orderBy: { score: "desc" } },
          qualityCheck: true,
        },
      })
    : null;

  return NextResponse.json({ opportunity, outreach });
}
