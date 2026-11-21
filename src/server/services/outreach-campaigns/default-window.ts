import { audit } from "../audit";
import { getSetting, setSetting } from "../settings";
import { CampaignValidationError } from "./service";
import { validateWindow, type SendWindow } from "./policy";

/**
 * The sending window for follow-ups that don't belong to a campaign (the global Day 3/7/14 sequence).
 * Campaigns carry their own. Stored in Settings so it can be changed without a redeploy.
 */
const KEY = "outreach.defaultWindow";

export const FALLBACK_WINDOW: SendWindow = { timezone: "UTC", days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 };

export async function getDefaultSendWindow(): Promise<SendWindow> {
  const v = await getSetting<Partial<SendWindow> | null>(KEY, null);
  if (!v || typeof v !== "object") return FALLBACK_WINDOW;
  const merged = { ...FALLBACK_WINDOW, ...v } as SendWindow;
  // A stored value that no longer validates falls back rather than blocking every follow-up or none.
  return validateWindow(merged).length === 0 ? merged : FALLBACK_WINDOW;
}

export async function setDefaultSendWindow(w: SendWindow, userId: string | null): Promise<SendWindow> {
  const problems = validateWindow(w);
  if (problems.length) throw new CampaignValidationError(problems);
  await setSetting(KEY, w, userId ?? undefined);
  await audit({ actor: userId ? "USER" : "SYSTEM", userId, action: "outreach.default_window_set", entityType: "Settings", entityId: KEY, detail: { timezone: w.timezone, days: w.days.join(","), startHour: w.startHour, endHour: w.endHour } });
  return w;
}
