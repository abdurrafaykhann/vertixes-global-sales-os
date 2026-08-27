import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { leadBulkStatusUpdateSchema } from "@/lib/validation/crm";
import { bulkUpdateLeadStatus } from "@/server/services/leads";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = leadBulkStatusUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const count = await bulkUpdateLeadStatus(parsed.data.leadIds, parsed.data.status);
  return NextResponse.json({ updated: count });
}
