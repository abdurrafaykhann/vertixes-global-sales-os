import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { listActivityFeed } from "@/server/services/activity";
import type { ActivityType } from "@prisma/client";

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const type = (url.searchParams.get("type") ?? undefined) as ActivityType | undefined;
  const search = url.searchParams.get("search") ?? undefined;
  const cursor = url.searchParams.get("cursor") ?? undefined;

  const feed = await listActivityFeed({ type, search, cursor });
  return NextResponse.json(feed);
}
