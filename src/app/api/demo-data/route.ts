import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { deleteDemoData } from "@/server/services/companies";

export async function DELETE() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await deleteDemoData();
  return NextResponse.json({ ok: true });
}
