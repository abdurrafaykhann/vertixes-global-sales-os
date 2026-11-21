import { db } from "@/server/db";
import type { Prisma } from "@prisma/client";

/**
 * Generic key/value config store (Settings model, Phase 1 schema —
 * previously unused). One row per key; callers own their own value
 * shape and provide a fallback for when the row doesn't exist yet.
 */
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.findUnique({ where: { key } });
  return row ? (row.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown, userId?: string) {
  return db.settings.upsert({
    where: { key },
    create: { key, value: value as Prisma.InputJsonValue, updatedById: userId },
    update: { value: value as Prisma.InputJsonValue, updatedById: userId },
  });
}

export interface OpportunityWeights {
  businessFit: number;
  problemSeverity: number;
  solutionFit: number;
  budgetPotential: number;
  evidenceConfidence: number;
  contactability: number;
}

export interface OpportunityTierThresholds {
  medium: number;
  high: number;
  veryHigh: number;
}

// Defaults from docs/workflows.md §Prioritization Engine — Opportunity Score.
export const DEFAULT_OPPORTUNITY_WEIGHTS: OpportunityWeights = {
  businessFit: 20,
  problemSeverity: 20,
  solutionFit: 20,
  budgetPotential: 15,
  evidenceConfidence: 15,
  contactability: 10,
};

export const DEFAULT_OPPORTUNITY_TIERS: OpportunityTierThresholds = {
  medium: 40,
  high: 65,
  veryHigh: 85,
};

const WEIGHTS_KEY = "opportunity.weights";
const TIERS_KEY = "opportunity.tiers";

export async function getOpportunityScoringConfig(): Promise<{
  weights: OpportunityWeights;
  tiers: OpportunityTierThresholds;
}> {
  const [weights, tiers] = await Promise.all([
    getSetting<OpportunityWeights>(WEIGHTS_KEY, DEFAULT_OPPORTUNITY_WEIGHTS),
    getSetting<OpportunityTierThresholds>(TIERS_KEY, DEFAULT_OPPORTUNITY_TIERS),
  ]);
  return { weights, tiers };
}

export async function updateOpportunityScoringConfig(
  input: { weights: OpportunityWeights; tiers: OpportunityTierThresholds },
  userId?: string,
) {
  await Promise.all([
    setSetting(WEIGHTS_KEY, input.weights, userId),
    setSetting(TIERS_KEY, input.tiers, userId),
  ]);
  return input;
}

// ---------------------------------------------------------------------
// Google Places API usage cap
// ---------------------------------------------------------------------
//
// Place Details calls that request `websiteUri`/`nationalPhoneNumber`
// bill at Google's Enterprise SKU ($35/1,000, only 1,000 free/month as
// of Google's March 2025 pricing change — see docs/cost-and-providers.md).
// This tracks a simple monthly counter so discovery can stop and fall
// back to free OSM discovery before ever incurring a real charge,
// rather than trusting a human to watch the Google Cloud billing
// dashboard. Not designed for high concurrency (a low-traffic internal
// tool) — a non-atomic read/increment is an acceptable tradeoff here.

const USAGE_KEY = "googlePlaces.placeDetailsUsage";
export const DEFAULT_GOOGLE_PLACES_MONTHLY_CAP = 900;

interface GooglePlacesUsage {
  month: string; // "YYYY-MM"
  count: number;
}

function currentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

export async function getGooglePlacesMonthlyCap(): Promise<number> {
  return getSetting<number>("googlePlaces.monthlyCap", DEFAULT_GOOGLE_PLACES_MONTHLY_CAP);
}

export async function setGooglePlacesMonthlyCap(cap: number, userId?: string) {
  await setSetting("googlePlaces.monthlyCap", cap, userId);
}

export async function getGooglePlacesUsage(): Promise<{ used: number; cap: number; remaining: number }> {
  const [usage, cap] = await Promise.all([
    getSetting<GooglePlacesUsage>(USAGE_KEY, { month: currentMonthKey(), count: 0 }),
    getGooglePlacesMonthlyCap(),
  ]);
  const used = usage.month === currentMonthKey() ? usage.count : 0;
  return { used, cap, remaining: Math.max(0, cap - used) };
}

/**
 * Records `n` Place Details calls against this month's usage. Resets
 * to 0 automatically when the calendar month rolls over.
 */
export async function recordGooglePlacesUsage(n: number): Promise<number> {
  const usage = await getSetting<GooglePlacesUsage>(USAGE_KEY, { month: currentMonthKey(), count: 0 });
  const month = currentMonthKey();
  const count = (usage.month === month ? usage.count : 0) + n;
  await setSetting(USAGE_KEY, { month, count });
  return count;
}

// ---------------------------------------------------------------------
// Outreach — daily send limit + follow-up sequence (Phase 6)
// ---------------------------------------------------------------------
//
// The daily counter is shared across initial Outreach sends and
// FollowUp sends — both use the same mailbox/sending capacity, so one
// limit protects both from ever exceeding a real mailbox's daily quota
// or looking like spam. Same non-atomic-counter tradeoff as
// Google Places usage above — acceptable for a low-traffic internal tool.

export const DEFAULT_DAILY_SEND_LIMIT = 50;
export const DEFAULT_FOLLOWUP_DAY_OFFSETS = [3, 7, 14];

const SEND_LIMIT_KEY = "outreach.dailySendLimit";
const FOLLOWUP_SEQUENCE_KEY = "outreach.followUpDayOffsets";
const SEND_USAGE_KEY = "outreach.dailySendUsage";

interface SendUsage {
  day: string; // "YYYY-MM-DD"
  count: number;
}

function currentDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function getDailySendLimit(): Promise<number> {
  return getSetting<number>(SEND_LIMIT_KEY, DEFAULT_DAILY_SEND_LIMIT);
}

export async function setDailySendLimit(limit: number, userId?: string) {
  await setSetting(SEND_LIMIT_KEY, limit, userId);
}

export async function getFollowUpDayOffsets(): Promise<number[]> {
  return getSetting<number[]>(FOLLOWUP_SEQUENCE_KEY, DEFAULT_FOLLOWUP_DAY_OFFSETS);
}

export async function setFollowUpDayOffsets(offsets: number[], userId?: string) {
  await setSetting(FOLLOWUP_SEQUENCE_KEY, offsets, userId);
}

// ---------------------------------------------------------------------
// Outreach "training" — editable tone/format without touching code
// ---------------------------------------------------------------------
//
// A dashboard-editable layer on top of the hard-coded strategist/QC
// rules in outreach-variants.ts — the same "train the agent from
// Settings, not code" pattern as the scoring weights above.
// customInstructions/toneNotes are appended to the AI prompt as
// additional guidance (never replacing the never-fabricate/evidence
// rules, which stay hard-coded and non-negotiable); extraBannedPhrases
// are checked the same way the built-in banned phrases are.

const OUTREACH_TRAINING_KEY = "outreach.training";

export interface OutreachTrainingConfig {
  toneNotes: string;
  signOff: string;
  wordCountMin: number;
  wordCountMax: number;
  extraBannedPhrases: string[];
  customInstructions: string;
}

export const DEFAULT_OUTREACH_TRAINING: OutreachTrainingConfig = {
  toneNotes: "Direct, plain-spoken, like a founder emailing a peer — not a marketer.",
  signOff: "Best regards,\nRafay\nFounder, Vertixes Global",
  wordCountMin: 80,
  wordCountMax: 140,
  extraBannedPhrases: [],
  customInstructions: "",
};

export async function getOutreachTraining(): Promise<OutreachTrainingConfig> {
  return getSetting<OutreachTrainingConfig>(OUTREACH_TRAINING_KEY, DEFAULT_OUTREACH_TRAINING);
}

export async function setOutreachTraining(config: OutreachTrainingConfig, userId?: string) {
  await setSetting(OUTREACH_TRAINING_KEY, config, userId);
  return config;
}

export async function getDailySendUsage(): Promise<{ used: number; limit: number; remaining: number }> {
  const [usage, limit] = await Promise.all([
    getSetting<SendUsage>(SEND_USAGE_KEY, { day: currentDayKey(), count: 0 }),
    getDailySendLimit(),
  ]);
  const used = usage.day === currentDayKey() ? usage.count : 0;
  return { used, limit, remaining: Math.max(0, limit - used) };
}

/** Records `n` sends (Outreach or FollowUp) against today's usage. */
export async function recordDailySendUsage(n: number): Promise<number> {
  const usage = await getSetting<SendUsage>(SEND_USAGE_KEY, { day: currentDayKey(), count: 0 });
  const day = currentDayKey();
  const count = (usage.day === day ? usage.count : 0) + n;
  await setSetting(SEND_USAGE_KEY, { day, count });
  return count;
}

// ---------------------------------------------------------------------
// Conversation Intelligence — escalation rules (Phase 7)
// ---------------------------------------------------------------------
//
// A recommended response is never auto-sent when AI confidence is below
// this threshold, or the reply's intent is PRICE, or the reply body
// matches a configured legal-topic keyword — those cases escalate the
// Conversation for a human instead. See docs/workflows.md's "AI Sales
// Agent → recommended response (auto-send only if autonomy level
// allows)" — this app's default is conservative: nothing auto-sends,
// escalation just marks which replies need the most careful human
// attention rather than a routine approve.

export const DEFAULT_ESCALATION_CONFIDENCE_THRESHOLD = 60;
export const DEFAULT_LEGAL_KEYWORDS = [
  "lawsuit",
  "lawyer",
  "attorney",
  "legal action",
  "sue",
  "liability",
  "contract terms",
  "breach",
  "cease and desist",
  "solicitor",
  "gdpr",
  "data protection",
  "subject access",
];

const ESCALATION_THRESHOLD_KEY = "conversation.escalationConfidenceThreshold";
const LEGAL_KEYWORDS_KEY = "conversation.legalKeywords";

export async function getConversationSettings(): Promise<{
  escalationConfidenceThreshold: number;
  legalKeywords: string[];
}> {
  const [escalationConfidenceThreshold, legalKeywords] = await Promise.all([
    getSetting<number>(ESCALATION_THRESHOLD_KEY, DEFAULT_ESCALATION_CONFIDENCE_THRESHOLD),
    getSetting<string[]>(LEGAL_KEYWORDS_KEY, DEFAULT_LEGAL_KEYWORDS),
  ]);
  return { escalationConfidenceThreshold, legalKeywords };
}

export async function updateConversationSettings(
  input: { escalationConfidenceThreshold: number; legalKeywords: string[] },
  userId?: string,
) {
  await Promise.all([
    setSetting(ESCALATION_THRESHOLD_KEY, input.escalationConfidenceThreshold, userId),
    setSetting(LEGAL_KEYWORDS_KEY, input.legalKeywords, userId),
  ]);
  return input;
}
