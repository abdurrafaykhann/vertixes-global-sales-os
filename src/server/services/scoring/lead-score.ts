import { computeCompleteness } from "../enrichment/completeness";

/**
 * Transparent lead score. A lead's score is the sum of named components, each computed from stored facts
 * with a stated maximum and a one-line reason. The AI's judgement is ONE component, capped, with its own
 * reasoning kept. A component whose inputs don't exist (no campaign to compare against, no AI assessment
 * yet) is marked unavailable and left out; the total is rescaled over what could be assessed. Missing
 * information is never treated as a good or bad signal, and never invented.
 */

export interface ScoreContact {
  name?: string | null;
  jobTitle?: string | null;
  email?: string | null;
  phone?: string | null;
  linkedinUrl?: string | null;
  facebookUrl?: string | null;
  instagramUrl?: string | null;
  isRoleAccount?: boolean;
  emailMxStatus?: "UNCHECKED" | "MX_FOUND" | "NO_MX" | "INVALID_SYNTAX";
  seniority?: "DECISION_MAKER" | "TEAM_MEMBER" | "UNKNOWN";
  /** Observed directly on the company's own site (provenance status VERIFIED). */
  emailVerified?: boolean;
  phoneVerified?: boolean;
}

export interface ScoreInput {
  company: {
    website?: string | null;
    industry?: string | null;
    location?: string | null;
    description?: string | null;
  };
  contacts: ScoreContact[];
  campaign?: { industry?: string | null; location?: string | null } | null;
  ai?: { score: number; reasoning: string } | null;
}

export interface ScoreComponent {
  key: "contactability" | "presence" | "completeness" | "industryFit" | "locationFit" | "ai";
  label: string;
  points: number;
  max: number;
  /** false = could not be assessed from the data on file; excluded from the total. */
  available: boolean;
  detail: string;
}

export type ScoreConfidence = "high" | "medium" | "low";

export interface ScoreBreakdown {
  version: 1;
  score: number; // 0-100
  earned: number;
  assessableMax: number;
  confidence: ScoreConfidence;
  components: ScoreComponent[];
  /** The raw AI assessment used, kept so the score can be recomputed without another AI call. */
  aiInput: { score: number; reasoning: string } | null;
  computedAt: string;
}

const filled = (v?: string | null) => Boolean(v && v.trim());
const STOP = new Set(["and", "the", "of", "in", "for", "services", "service", "company", "co", "ltd", "limited", "uk"]);

function tokens(v?: string | null): string[] {
  return (v ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** Share of the target's meaningful words that also appear in the candidate (singular/plural tolerant). */
function overlap(target: string[], candidate: string[]): number {
  if (target.length === 0) return 0;
  const norm = (t: string) => t.replace(/s$/, "");
  const cand = new Set(candidate.map(norm));
  return target.filter((t) => cand.has(norm(t))).length / target.length;
}

function contactability(contacts: ScoreContact[]): ScoreComponent {
  const parts: string[] = [];
  let pts = 0;
  const emailed = contacts.filter((c) => filled(c.email) && c.emailMxStatus !== "NO_MX" && c.emailMxStatus !== "INVALID_SYNTAX");
  const bestEmail = emailed.find((c) => c.emailVerified) ?? emailed[0];
  if (bestEmail) {
    pts += bestEmail.emailVerified ? 14 : 8;
    parts.push(bestEmail.emailVerified ? "email found on the company's own site (+14)" : "email on file, not independently verified (+8)");
    if (bestEmail.emailMxStatus === "MX_FOUND") {
      pts += 3;
      parts.push("its domain accepts email (+3)");
    }
  } else if (contacts.some((c) => filled(c.email))) {
    parts.push("the only email's domain can't receive mail (0)");
  } else {
    parts.push("no email (0)");
  }
  const phoned = contacts.filter((c) => filled(c.phone));
  if (phoned.length > 0) {
    const verified = phoned.some((c) => c.phoneVerified);
    pts += verified ? 8 : 5;
    parts.push(verified ? "phone found on the company's own site (+8)" : "phone on file, not independently verified (+5)");
  } else {
    parts.push("no phone (0)");
  }
  const named = contacts.filter((c) => filled(c.name) && c.name!.trim().toLowerCase() !== "general contact");
  if (named.some((c) => c.seniority === "DECISION_MAKER")) {
    pts += 5;
    parts.push("named decision-maker (+5)");
  } else if (named.length > 0) {
    pts += 3;
    parts.push("named contact person (+3)");
  } else {
    parts.push("no named person (0)");
  }
  return { key: "contactability", label: "Contactability", points: Math.min(30, pts), max: 30, available: true, detail: parts.join("; ") };
}

function presence(input: ScoreInput): ScoreComponent {
  const parts: string[] = [];
  let pts = 0;
  if (filled(input.company.website)) {
    pts += 10;
    parts.push("has a website (+10)");
  } else parts.push("no website on file (0)");
  const social = input.contacts.some((c) => filled(c.linkedinUrl) || filled(c.facebookUrl) || filled(c.instagramUrl));
  if (social) {
    pts += 5;
    parts.push("social profile found (+5)");
  } else parts.push("no social profile found (0)");
  return { key: "presence", label: "Online presence", points: pts, max: 15, available: true, detail: parts.join("; ") };
}

function completenessComponent(input: ScoreInput): ScoreComponent {
  const c = computeCompleteness({ ...input.company, contacts: input.contacts });
  const pts = Math.round((c.score / 100) * 15);
  return {
    key: "completeness",
    label: "Data completeness",
    points: pts,
    max: 15,
    available: true,
    detail: c.missing.length ? `${c.score}% complete; missing ${c.missing.join(", ")}` : "all basic details on file",
  };
}

function industryFit(input: ScoreInput): ScoreComponent {
  const base = { key: "industryFit" as const, label: "Industry fit", max: 15 };
  const target = tokens(input.campaign?.industry);
  if (target.length === 0) return { ...base, points: 0, available: false, detail: "no campaign industry to compare against" };
  if (!filled(input.company.industry)) return { ...base, points: 0, available: false, detail: "this company's industry isn't recorded" };
  const share = overlap(target, tokens(input.company.industry));
  const pts = share >= 1 ? 15 : share > 0 ? 8 : 0;
  return {
    ...base,
    points: pts,
    available: true,
    detail: `${input.company.industry} vs campaign "${input.campaign!.industry}": ${share >= 1 ? "matches" : share > 0 ? "partly matches" : "no match"}`,
  };
}

function locationFit(input: ScoreInput): ScoreComponent {
  const base = { key: "locationFit" as const, label: "Location fit", max: 10 };
  const target = tokens(input.campaign?.location);
  if (target.length === 0) return { ...base, points: 0, available: false, detail: "no campaign location to compare against" };
  if (!filled(input.company.location)) return { ...base, points: 0, available: false, detail: "this company's location isn't recorded" };
  const share = overlap(target, tokens(input.company.location));
  const pts = share >= 0.5 ? 10 : 0;
  return {
    ...base,
    points: pts,
    available: true,
    detail: `${input.company.location} vs campaign "${input.campaign!.location}": ${pts ? "in the target area" : "not clearly in the target area"}`,
  };
}

function aiComponent(input: ScoreInput): ScoreComponent {
  const base = { key: "ai" as const, label: "AI assessment", max: 15 };
  if (!input.ai) return { ...base, points: 0, available: false, detail: "not run yet. Use Qualify to add it" };
  const score = Math.max(0, Math.min(100, input.ai.score));
  return { ...base, points: Math.round((score / 100) * 15), available: true, detail: `${score}/100 from the AI: ${input.ai.reasoning}` };
}

export function computeLeadScore(input: ScoreInput, now: Date = new Date()): ScoreBreakdown {
  const components = [contactability(input.contacts), presence(input), completenessComponent(input), industryFit(input), locationFit(input), aiComponent(input)];
  const usable = components.filter((c) => c.available);
  const earned = usable.reduce((s, c) => s + c.points, 0);
  const assessableMax = usable.reduce((s, c) => s + c.max, 0);
  const score = assessableMax === 0 ? 0 : Math.round((earned / assessableMax) * 100);

  const unavailable = components.length - usable.length;
  const confidence: ScoreConfidence = unavailable === 0 ? "high" : unavailable <= 2 ? "medium" : "low";

  return { version: 1, score, earned, assessableMax, confidence, components, aiInput: input.ai ?? null, computedAt: now.toISOString() };
}

/** Reads a stored breakdown back safely (it is JSON in the database). */
export function parseBreakdown(raw: unknown): ScoreBreakdown | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Partial<ScoreBreakdown>;
  if (b.version !== 1 || typeof b.score !== "number" || !Array.isArray(b.components)) return null;
  return b as ScoreBreakdown;
}
