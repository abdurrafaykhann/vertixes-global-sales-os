import { audit } from "../audit";
import { getSetting, setSetting } from "../settings";

/**
 * The global outbound kill switch. Stored in the database (Settings) so it can be flipped instantly from
 * the UI without a redeploy, and read by SendGate on every send. Fails safe: if the value can't be read,
 * the switch is treated as ON (nothing sends) rather than OFF.
 */
const KEY = "outreach.killSwitch";

export interface KillSwitchState {
  on: boolean;
  by: string | null;
  at: string | null;
  reason: string | null;
}

const OFF: KillSwitchState = { on: false, by: null, at: null, reason: null };

export async function getKillSwitch(): Promise<KillSwitchState> {
  try {
    const v = await getSetting<Partial<KillSwitchState> | null>(KEY, null);
    return v && typeof v === "object" ? { ...OFF, ...v, on: v.on === true } : OFF;
  } catch {
    return { on: true, by: null, at: null, reason: "Kill switch state could not be read; failing safe." };
  }
}

export async function isKillSwitchOn(): Promise<boolean> {
  return (await getKillSwitch()).on;
}

export async function setKillSwitch(on: boolean, userId: string | null, reason?: string): Promise<KillSwitchState> {
  const state: KillSwitchState = { on, by: userId, at: new Date().toISOString(), reason: reason?.trim() || null };
  await setSetting(KEY, state, userId ?? undefined);
  await audit({
    actor: userId ? "USER" : "SYSTEM",
    userId,
    action: on ? "outreach.kill_switch_on" : "outreach.kill_switch_off",
    entityType: "Settings",
    entityId: KEY,
    detail: { reason: state.reason },
  });
  return state;
}
