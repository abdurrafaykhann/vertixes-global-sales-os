import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { z } from "zod";
import { deleteLeads } from "@/server/services/leads";
import { audit } from "@/server/services/audit";

const bulkDeleteSchema = z.object({ leadIds: z.array(z.string().min(1)).min(1) });

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = bulkDeleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const count = await deleteLeads(parsed.data.leadIds);
  await audit({
    actor: "USER",
    userId: session.user.id,
    action: "lead.bulk_delete",
    entityType: "Lead",
    entityId: `bulk:${parsed.data.leadIds.length}`,
    detail: { requested: parsed.data.leadIds.length, deleted: count, leadIds: parsed.data.leadIds.slice(0, 200) },
  });
  return NextResponse.json({ deleted: count });
}
