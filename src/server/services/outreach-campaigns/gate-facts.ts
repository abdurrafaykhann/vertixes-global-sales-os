import { db } from "@/server/db";
import type { CampaignFacts } from "../send-gate";
import { capRemaining, isWithinSendWindow, startOfLocalDay } from "./policy";
import { getDefaultSendWindow } from "./default-window";

/** Counts everything a campaign has sent since its local midnight (first emails + follow-ups). */
export async function campaignSentToday(campaignId: string, timezone: string, now: Date = new Date()): Promise<number> {
  const since = startOfLocalDay(now, timezone);
  const [first, followUps] = await Promise.all([
    db.outreach.count({ where: { campaignId, status: "SENT", sentAt: { gte: since } } }),
    db.followUp.count({ where: { campaignId, status: "SENT", sentAt: { gte: since } } }),
  ]);
  return first + followUps;
}

/** The campaign's live status, window and remaining cap as SendGate facts. Null when not a campaign message. */
export async function loadCampaignFacts(campaignId: string | null | undefined, now: Date = new Date()): Promise<CampaignFacts | null> {
  if (!campaignId) return null;
  const c = await db.outreachCampaign.findUnique({ where: { id: campaignId } });
  // A message that names a campaign which no longer exists must not slip through as "no campaign".
  if (!c) return { status: "COMPLETED", withinWindow: false, capRemaining: 0 };
  const sent = await campaignSentToday(c.id, c.timezone, now);
  return {
    status: c.status,
    withinWindow: isWithinSendWindow(now, { timezone: c.timezone, days: c.sendDays, startHour: c.windowStartHour, endHour: c.windowEndHour }),
    capRemaining: capRemaining(sent, c.dailyCap),
  };
}

/** Facts for scheduled mail outside a campaign: only the default window applies (no campaign status or cap). */
export async function loadDefaultWindowFacts(now: Date = new Date()): Promise<CampaignFacts> {
  const w = await getDefaultSendWindow();
  return { status: "ACTIVE", withinWindow: isWithinSendWindow(now, w), capRemaining: Number.MAX_SAFE_INTEGER };
}
