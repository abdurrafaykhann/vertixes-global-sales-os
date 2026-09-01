import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { listLeadIndustries } from "@/server/services/leads";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const industries = await listLeadIndustries();
  return NextResponse.json({ industries });
}
