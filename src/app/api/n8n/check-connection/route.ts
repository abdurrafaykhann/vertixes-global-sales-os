import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { checkN8nConnection } from "@/server/services/n8n-integration";

export async function POST() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const result = await checkN8nConnection();
  return NextResponse.json(result);
}
