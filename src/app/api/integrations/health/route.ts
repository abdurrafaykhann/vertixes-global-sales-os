import { handle } from "@/server/services/outreach-campaigns/http";
import { listHealth, runHealthChecks } from "@/server/services/integrations/health";
import { activeVersion } from "@/server/services/crypto";
import { credentialVersionCounts } from "@/server/services/vault-rotation";

export async function GET() {
  return handle(async () => ({ health: await listHealth(), vault: { activeVersion: activeVersion(), credentialsByVersion: await credentialVersionCounts() } }));
}

/** Runs every check now (SMTP/IMAP logins, n8n request, database ping) and returns the updated rows. */
export async function POST() {
  return handle(async () => ({ health: await runHealthChecks() }));
}
