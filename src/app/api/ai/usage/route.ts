import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getAiUsageSummary } from "@/server/services/ai-runs";

// Per-provider AI usage, failures and latency — the data behind quota/health visibility.
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const raw = Number(new URL(req.url).searchParams.get("days") ?? 1);
  const days = Number.isFinite(raw) ? Math.min(Math.max(Math.trunc(raw), 1), 90) : 1;
  return NextResponse.json({ days, providers: await getAiUsageSummary(days) });
}
