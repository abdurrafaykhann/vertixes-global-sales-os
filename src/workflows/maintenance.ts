import { campaignTickStep, healthCheckStep, followUpScanStep, pollInboxStep, recoverStuckStep } from "./steps/maintenance-steps";

/**
 * The scheduled heartbeat (one Vercel Schedule, every 15 minutes). Independent steps, each
 * retried on its own: one failing never blocks the others.
 */
export async function maintenanceWorkflow() {
  "use workflow";
  const errors: string[] = [];

  // Recovery first: it keeps already-running work alive even if the others have problems.
  let recovery = null;
  try {
    recovery = await recoverStuckStep();
  } catch (err) {
    errors.push(`recover: ${err instanceof Error ? err.message : String(err)}`);
  }

  let inbox = null;
  try {
    inbox = await pollInboxStep();
  } catch (err) {
    errors.push(`inbox: ${err instanceof Error ? err.message : String(err)}`);
  }

  let followUps = null;
  try {
    followUps = await followUpScanStep();
  } catch (err) {
    errors.push(`followups: ${err instanceof Error ? err.message : String(err)}`);
  }

  let campaigns = null;
  try {
    campaigns = await campaignTickStep();
  } catch (err) {
    errors.push(`campaigns: ${err instanceof Error ? err.message : String(err)}`);
  }

  let health = null;
  try {
    health = await healthCheckStep();
  } catch (err) {
    errors.push(`health: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { recovery, inbox, followUps, campaigns, health, errors };
}
