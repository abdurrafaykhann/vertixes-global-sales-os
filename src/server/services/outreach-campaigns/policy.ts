/**
 * Pure outreach-campaign policy: send windows, daily caps, constrained templates and sequence
 * validation. No I/O, no clock reads (callers pass `now`), so every rule is a table that can be
 * tested exhaustively. SendGate and the campaign runner both consume these, so "what a campaign
 * allows" is defined in exactly one place.
 */

export type ApprovalMode = "REVIEW_EACH" | "PRE_APPROVED_TEMPLATE";

export interface SendWindow {
  /** IANA time zone, e.g. "Europe/London". */
  timezone: string;
  /** Days of week the campaign may send on: 0 = Sunday … 6 = Saturday. */
  days: number[];
  /** Local hour the window opens (inclusive), 0-23. */
  startHour: number;
  /** Local hour the window closes (exclusive), 1-24. */
  endHour: number;
}

export const MAX_STEPS = 6;
export const MAX_DAILY_CAP = 500;

// ───────────────────────────────── time zones ─────────────────────────────────

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The wall-clock weekday (0-6) and hour (0-23) at instant `d` in `timezone`. */
export function localParts(d: Date, timezone: string): { weekday: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { weekday: WEEKDAYS.indexOf(get("weekday")), hour: Number(get("hour")) % 24, minute: Number(get("minute")) };
}

export function isWithinSendWindow(now: Date, w: SendWindow): boolean {
  const { weekday, hour } = localParts(now, w.timezone);
  return w.days.includes(weekday) && hour >= w.startHour && hour < w.endHour;
}

/** The first moment at or after `now` when sending is allowed (hour granularity), or null if the window never opens. */
export function nextWindowOpen(now: Date, w: SendWindow): Date | null {
  if (isWithinSendWindow(now, w)) return now;
  const hourMs = 60 * 60 * 1000;
  // Step to the next whole hour, then scan up to 8 days of hours (covers any weekly pattern plus DST).
  let t = new Date(Math.ceil(now.getTime() / hourMs) * hourMs);
  for (let i = 0; i < 24 * 8; i++, t = new Date(t.getTime() + hourMs)) {
    if (isWithinSendWindow(t, w)) {
      // Back up to the exact minute the local hour started (handles zones on a half-hour offset).
      const { minute } = localParts(t, w.timezone);
      return new Date(t.getTime() - minute * 60 * 1000);
    }
  }
  return null;
}

/** The instant the current local day started in `timezone` (used for "sent today" counts). */
export function startOfLocalDay(now: Date, timezone: string): Date {
  const { hour, minute } = localParts(now, timezone);
  const sinceMidnight = (hour * 60 + minute) * 60 * 1000;
  // Seconds/milliseconds don't matter for a day boundary at minute granularity, but keep them exact.
  const base = now.getTime() - (now.getUTCSeconds() * 1000 + now.getUTCMilliseconds());
  return new Date(base - sinceMidnight);
}

export function validateWindow(w: SendWindow): string[] {
  const errors: string[] = [];
  if (!isValidTimezone(w.timezone)) errors.push(`"${w.timezone}" is not a valid time zone.`);
  if (w.days.length === 0) errors.push("Choose at least one day to send on.");
  if (w.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) errors.push("Days must be between 0 (Sunday) and 6 (Saturday).");
  if (!Number.isInteger(w.startHour) || w.startHour < 0 || w.startHour > 23) errors.push("The window must open at an hour from 0 to 23.");
  if (!Number.isInteger(w.endHour) || w.endHour < 1 || w.endHour > 24) errors.push("The window must close at an hour from 1 to 24.");
  if (w.endHour <= w.startHour) errors.push("The window must close after it opens.");
  return errors;
}

// ───────────────────────────────── templates ──────────────────────────────────

/**
 * A pre-approved template may only substitute these variables, each of which comes from a stored fact.
 * Nothing free-form and nothing AI-written can enter a message that skips per-message review.
 */
export const TEMPLATE_VARIABLES = ["firstName", "companyName"] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

const VAR_RE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

export function extractVariables(template: string): string[] {
  return [...new Set([...template.matchAll(VAR_RE)].map((m) => m[1]))];
}

export function validateTemplate(template: string): string[] {
  const errors: string[] = [];
  const unknown = extractVariables(template).filter((v) => !(TEMPLATE_VARIABLES as readonly string[]).includes(v));
  if (unknown.length) errors.push(`Unknown variable${unknown.length > 1 ? "s" : ""}: ${unknown.map((u) => `{{${u}}}`).join(", ")}. Allowed: ${TEMPLATE_VARIABLES.map((v) => `{{${v}}}`).join(", ")}.`);
  // Stray braces usually mean a typo'd variable that would otherwise be sent literally.
  const stripped = template.replace(VAR_RE, "");
  if (/[{}]/.test(stripped)) errors.push("Template contains a stray { or }; variables must look like {{firstName}}.");
  return errors;
}

export type RenderResult = { ok: true; text: string } | { ok: false; missing: string[] };

/** Substitutes variables. A variable with no real value is a failure, never a guess or a blank. */
export function renderTemplate(template: string, vars: Partial<Record<TemplateVariable, string | null | undefined>>): RenderResult {
  const missing: string[] = [];
  const text = template.replace(VAR_RE, (_m, name: string) => {
    const v = (vars as Record<string, string | null | undefined>)[name];
    if (!v || !v.trim()) {
      missing.push(name);
      return "";
    }
    return v.trim();
  });
  return missing.length ? { ok: false, missing: [...new Set(missing)] } : { ok: true, text };
}

/** First name from a real contact name; a placeholder like "General Contact" has none (never guessed). */
export function firstNameOf(name: string | null | undefined): string | null {
  const n = (name ?? "").trim();
  if (!n || /^general contact$/i.test(n)) return null;
  const first = n.split(/\s+/)[0].replace(/[^\p{L}'’-]/gu, "");
  return /^(dr|mr|mrs|ms|miss|prof)\.?$/i.test(first) ? (n.split(/\s+/)[1] ?? null) : first || null;
}

/** A change to the wording must invalidate any approval given to the old wording. */
export function templateFingerprint(subject: string, body: string): string {
  let h = 5381;
  const s = `${subject}\u0000${body}`;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `v1:${(h >>> 0).toString(16)}:${s.length}`;
}

// ───────────────────────────────── sequences ──────────────────────────────────

export interface StepInput {
  stepIndex: number;
  dayOffset: number;
  approvalMode: ApprovalMode;
  subjectTemplate?: string | null;
  bodyTemplate?: string | null;
}

/**
 * Step 0 is the first email. It is ALWAYS reviewed message-by-message and is written by the strategist
 * pipeline, never from a template. Later steps may be REVIEW_EACH (an AI draft per recipient, reviewed)
 * or PRE_APPROVED_TEMPLATE (variable-only substitution into wording a person approved once).
 */
export function validateSteps(steps: StepInput[]): string[] {
  const errors: string[] = [];
  if (steps.length === 0) return ["A campaign needs at least one step."];
  if (steps.length > MAX_STEPS) errors.push(`A campaign can have at most ${MAX_STEPS} steps.`);
  const sorted = [...steps].sort((a, b) => a.stepIndex - b.stepIndex);
  sorted.forEach((s, i) => {
    if (s.stepIndex !== i) errors.push("Steps must be numbered 0, 1, 2… without gaps.");
    if (!Number.isInteger(s.dayOffset) || s.dayOffset < 0 || s.dayOffset > 90) errors.push(`Step ${s.stepIndex}: day offset must be 0-90.`);
    if (i === 0) {
      if (s.dayOffset !== 0) errors.push("Step 0 is the first email and goes out on day 0.");
      if (s.approvalMode !== "REVIEW_EACH") errors.push("The first email is always reviewed before it is sent; it cannot be pre-approved.");
      if (s.subjectTemplate || s.bodyTemplate) errors.push("The first email is written per company by the outreach strategist; it does not use a template.");
    } else {
      if (s.dayOffset <= sorted[i - 1].dayOffset) errors.push(`Step ${s.stepIndex} must come after step ${s.stepIndex - 1}.`);
      if (s.approvalMode === "PRE_APPROVED_TEMPLATE") {
        if (!s.subjectTemplate?.trim() || !s.bodyTemplate?.trim()) errors.push(`Step ${s.stepIndex}: a pre-approved step needs both a subject and a body template.`);
        for (const t of [s.subjectTemplate, s.bodyTemplate]) if (t) for (const e of validateTemplate(t)) errors.push(`Step ${s.stepIndex}: ${e}`);
      } else if (s.subjectTemplate || s.bodyTemplate) {
        errors.push(`Step ${s.stepIndex}: templates only apply to pre-approved steps.`);
      }
    }
  });
  return [...new Set(errors)];
}

// ──────────────────────────────────── caps ────────────────────────────────────

export function capRemaining(sentToday: number, dailyCap: number): number {
  return Math.max(0, dailyCap - sentToday);
}
