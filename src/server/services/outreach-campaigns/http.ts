import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { CampaignValidationError } from "./service";
import { ReviewError } from "./review";
import { CrmError } from "../crm/tasks-notes";
import { DealError } from "../crm/deals";
import { MergeError } from "../crm/merge";
import { AdminError } from "../admin/guard";

/**
 * Shared plumbing for the campaign API routes: require a signed-in user, run the handler, and turn the
 * errors a person can act on into clear responses (never a bare 500 with a stack trace).
 */
export async function handle(fn: (userId: string) => Promise<unknown>, status = 200): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await fn(session.user.id), { status });
  } catch (err) {
    if (err instanceof CampaignValidationError) return NextResponse.json({ error: err.message, problems: err.problems }, { status: 422 });
    if (err instanceof AdminError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof ReviewError || err instanceof MergeError) return NextResponse.json({ error: err.message }, { status: 409 });
    if (err instanceof CrmError || err instanceof DealError) return NextResponse.json({ error: err.message }, { status: 422 });
    console.error("Outreach campaign API error:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Something went wrong." }, { status: 400 });
  }
}
