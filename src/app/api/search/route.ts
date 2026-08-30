import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { globalSearch } from "@/server/services/search";

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const q = url.searchParams.get("q") ?? "";
  if (q.trim().length < 2) return NextResponse.json({ results: [] });

  const results = await globalSearch(q);
  return NextResponse.json({ results });
}
