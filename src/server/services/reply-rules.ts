import type { ReplyIntent } from "@prisma/client";

/**
 * Deterministic rules around the AI reply classifier. The classifier is a model and can be wrong, so the
 * things that must never be missed (pricing, legal topics, a request to stop) are also checked here with
 * plain pattern matching, and the combined decision is made by ONE pure function (decideReply) used by
 * both production and the evaluation harness, so what is measured is exactly what runs.
 *
 * The rules only ever make the system MORE cautious: they escalate to a person or stop contact. They
 * never send anything and never invent a fact.
 */

// ───────────────────────────── ignoring quoted text ─────────────────────────────

/** The part of a reply the person actually wrote: drops quoted lines and everything after "On … wrote:". */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*(on .{5,200} wrote:|-{2,}\s*original message\s*-{2,}|-{2,}\s*forwarded message\s*-{2,}|from:\s.+@.+)\s*$/i.test(line)) break;
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

// ───────────────────────────────── pricing ─────────────────────────────────

const PRICE_RE = /\b(price[sd]?|pricing|costs?|costing|quotes?|quotation|how much|budgets?|rate card|fees?|ballpark|estimate[sd]?|per (month|year|hour|seat|user))\b/i;

export function mentionsPricing(text: string): boolean {
  return PRICE_RE.test(stripQuoted(text));
}

// ─────────────────────────────────── legal ───────────────────────────────────

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The first legal-topic keyword found as a WHOLE word or phrase (with common endings: sue/sued/sues).
 * A plain substring check would match "sue" inside "issue" and send almost every reply to a human.
 */
export function matchesLegalKeyword(text: string, keywords: string[]): string | null {
  const body = stripQuoted(text);
  return (
    keywords.find((k) => {
      const kw = k.trim();
      return kw.length > 0 && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(kw)}(?:s|es|d|ed)?(?![\\p{L}\\p{N}])`, "iu").test(body);
    }) ?? null
  );
}

// ───────────────────────────────── unsubscribe ─────────────────────────────────

const UNSUBSCRIBE_PATTERNS: [RegExp, string][] = [
  [/\bunsubscribe\b/i, "unsubscribe"],
  [/\b(remove|delete) (me|us|my (email|address|details)|our (email|address|details)|this (email|address))\b/i, "asks to be removed"],
  [/\btake (me|us) off\b/i, "asks to be taken off the list"],
  [/\b(stop|quit|cease|no more) (emailing|e-mailing|sending|contacting|messaging|mailing|writing to)\b/i, "asks us to stop"],
  [/\b(do not|don'?t|dont|never) (contact|email|e-mail|write to|message|mail|send)( me| us| anything)?\b/i, "asks us not to contact them"],
  [/\bopt[- ]?out\b/i, "opt out"],
  [/\b(don'?t|do not|dont) want (any )?(more |further |these |your |to (receive|get|hear))?\s*(e-?mails?|messages?|mail|correspondence|from you)\b/i, "does not want more emails"],
  [/\bno more (e-?mails?|messages|mail)\b/i, "asks for no more emails"],
  [/\bno longer (wish|want|need|require)( to)? (receive|hear|get|be contacted|your emails?)/i, "no longer wants emails"],
  [/\b(report|reporting|mark|marking) (you|this|these|your (email|message)s?)( as| for)? spam\b/i, "spam complaint"],
  [/\bspam\b[\s\S]*\b(stop|remove|unsubscribe)\b|\b(stop|remove|unsubscribe)\b[\s\S]*\bspam\b/i, "spam complaint"],
  [/\bleave (me|us) alone\b/i, "asks to be left alone"],
  [/^\s*stop\s*[.!]*\s*$/i, "replied STOP"],
];

/** Phrases that look like a request to stop but say the opposite ("please don't unsubscribe us"). */
const UNSUBSCRIBE_NEGATION = /\b(don'?t|do not|please don'?t|never|not)\s+(unsubscribe|remove|take)\b/i;

/** Why this reply looks like a request to stop contact, or null. Errs towards honouring the request. */
export function detectUnsubscribe(text: string): string | null {
  const body = stripQuoted(text);
  if (UNSUBSCRIBE_NEGATION.test(body)) return null;
  for (const [re, why] of UNSUBSCRIBE_PATTERNS) if (re.test(body)) return why;
  return null;
}

// ─────────────────────────────────── decision ───────────────────────────────────

export interface DecisionInput {
  intent: ReplyIntent;
  confidence: number;
  body: string;
  legalKeywords: string[];
  confidenceThreshold: number;
}

export interface Decision {
  /** The intent to act on: the classifier's, unless the wording is a clear request to stop. */
  intent: ReplyIntent;
  unsubscribe: boolean;
  /** Set when the wording overrode the classifier's intent. */
  overriddenBy: string | null;
  priceMentioned: boolean;
  legalHit: string | null;
  lowConfidence: boolean;
  escalate: boolean;
  escalationReason: string | null;
}

export function decideReply(i: DecisionInput): Decision {
  const stopWording = detectUnsubscribe(i.body);
  const intent: ReplyIntent = stopWording ? "UNSUBSCRIBE" : i.intent;
  const unsubscribe = intent === "UNSUBSCRIBE";
  const overriddenBy = stopWording && i.intent !== "UNSUBSCRIBE" ? stopWording : null;

  const priceMentioned = i.intent === "PRICE" || mentionsPricing(i.body);
  const legalHit = matchesLegalKeyword(i.body, i.legalKeywords);
  const lowConfidence = i.confidence < i.confidenceThreshold;
  // A legal topic always goes to a person, even alongside a request to stop (we still honour the request).
  const escalate = Boolean(legalHit) || (!unsubscribe && (lowConfidence || priceMentioned));
  const escalationReason = !escalate
    ? null
    : legalHit
      ? `Legal-topic keyword matched: "${legalHit}".`
      : priceMentioned
        ? "Pricing question — requires human judgment."
        : `Low classification confidence (${i.confidence}%).`;

  return { intent, unsubscribe, overriddenBy, priceMentioned, legalHit, lowConfidence, escalate, escalationReason };
}

// ──────────────────────────────── meeting hand-off ────────────────────────────────

/** When someone asks for a meeting or demo, point them at the real booking link instead of inventing times. */
export function withBookingLink(draft: string, intent: ReplyIntent, bookingUrl: string | null): string {
  if (!bookingUrl || (intent !== "REQUEST_MEETING" && intent !== "REQUEST_DEMO")) return draft;
  if (draft.includes(bookingUrl)) return draft;
  return `${draft.trimEnd()}\n\nYou can choose a time that suits you here: ${bookingUrl}`;
}

// ────────────────────────────────── referrals ──────────────────────────────────

export interface ReferralCandidate {
  email: string;
  /** Only when the name is written next to the address in the reply; never guessed. */
  name: string | null;
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const NAME = String.raw`[A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+){0,2}`;

/**
 * Addresses a person gave us in a reply that point elsewhere ("speak to Sam Lee, sam@x.com"). Only
 * addresses literally present in what they wrote count (not in quoted text), excluding their own and ours.
 * The name is taken only when it sits directly beside the address.
 */
export function extractReferrals(body: string, exclude: { senderEmail?: string | null; ownEmails?: string[]; knownEmails?: string[] }, max = 2): ReferralCandidate[] {
  const text = stripQuoted(body);
  const skip = new Set([exclude.senderEmail, ...(exclude.ownEmails ?? []), ...(exclude.knownEmails ?? [])].filter((e): e is string => Boolean(e)).map((e) => e.toLowerCase()));
  const out: ReferralCandidate[] = [];
  for (const m of text.matchAll(EMAIL_RE)) {
    const email = m[0].toLowerCase().replace(/[.,;:]+$/, "");
    if (skip.has(email) || out.some((o) => o.email === email) || /\.(png|jpe?g|gif|svg)$/i.test(email)) continue;
    const before = text.slice(Math.max(0, (m.index ?? 0) - 80), m.index ?? 0);
    const after = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 3);
    // "Sam Lee <sam@x.com>" / "Sam Lee (sam@x.com)" / "Sam Lee, sam@x.com" / "contact Sam Lee at sam@x.com"
    const named =
      before.match(new RegExp(`(${NAME})\\s*[<(\\[]\\s*$`, "u")) ??
      before.match(new RegExp(`(${NAME})\\s*(?:at|on|is|:|,|-|–|—)\\s*$`, "u"));
    const name = named?.[1]?.trim().replace(/^(Contact|Speak|Talk|Email|Ask|Try|Please|Reach|Our|My)\s+/u, "") || null;
    void after;
    out.push({ email, name: name && /\s|^[A-Z]/u.test(name) && !/^(Please|Contact|Email|Our|My|The|Hi|Hello|Thanks|Regards|Best|Kind)$/i.test(name) ? name : null });
    if (out.length >= max) break;
  }
  return out;
}
