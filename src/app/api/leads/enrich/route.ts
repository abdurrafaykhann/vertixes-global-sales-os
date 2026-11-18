import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/server/auth";
import { createBackgroundJob } from "@/server/services/background-jobs";
import { enrichLead } from "@/server/services/enrichment/enrich-lead";

// One lead is enriched inline (a handful of page fetches); several become a durable background job.
export const maxDuration = 60;

const schema = z.object({ leadIds: z.array(z.string().min(1)).min(1).max(200) });

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const leadIds = [...new Set(parsed.data.leadIds)];

  if (leadIds.length === 1) {
    const result = await enrichLead(leadIds[0]);
    return NextResponse.json({ kind: "sync", result });
  }

  const job = await createBackgroundJob("ENRICH", leadIds, session.user.id);
  return NextResponse.json({ kind: "job", jobId: job.id, total: leadIds.length }, { status: 202 });
}
