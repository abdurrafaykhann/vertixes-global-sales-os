import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getN8nIntegrationStatus } from "@/server/services/n8n-integration";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const status = await getN8nIntegrationStatus();
  return NextResponse.json(status);
}
