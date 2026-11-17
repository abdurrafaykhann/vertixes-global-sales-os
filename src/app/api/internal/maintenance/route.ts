import { NextResponse } from "next/server";
import { start } from "workflow/api";
import { isAuthorizedCron } from "@/server/security/cron-auth";
import { maintenanceWorkflow } from "@/workflows/maintenance";

/**
 * Target of the 15-minute schedule in vercel.json. Public URL, so it is protected by CRON_SECRET
 * (Vercel sends it as a Bearer token); with no secret configured it refuses everything. It only STARTS
 * the maintenance workflow and returns — the work happens (durably, with retries) in the workflow.
 */
async function handle(req: Request) {
  if (!isAuthorizedCron(req.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const run = await start(maintenanceWorkflow, []);
  return NextResponse.json({ started: true, runId: run.runId }, { status: 202 });
}

export const POST = handle;
export const GET = handle; // some Vercel plans/configs invoke path schedules with GET
