/**
 * Date ranges and time buckets for reports. Pure and UTC-based so the same data always produces the same
 * chart, wherever the server runs. A range is half-open, [from, to): `to` is the first instant NOT included,
 * which makes adjacent ranges tile without double-counting an instant.
 */

export type Granularity = "day" | "week" | "month";
export type Preset = "7d" | "30d" | "90d" | "ytd" | "custom";

export interface DateRange {
  from: Date;
  to: Date;
}

export const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_RANGE_DAYS = 366;

export class RangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RangeError";
  }
}

const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const parseDay = (s: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? d : null;
};

/**
 * Presets end at the end of today (inclusive of today). A custom range is two YYYY-MM-DD dates, BOTH inclusive
 * as a person reads them; internally `to` becomes the start of the day after.
 */
export function resolveRange(q: { preset?: string | null; from?: string | null; to?: string | null }, now: Date = new Date()): DateRange & { preset: Preset } {
  const tomorrow = new Date(startOfUtcDay(now).getTime() + DAY_MS);
  if (q.from || q.to) {
    const from = q.from ? parseDay(q.from) : null;
    const lastDay = q.to ? parseDay(q.to) : null;
    if (!from || !lastDay) throw new RangeError("Dates must look like 2026-03-31.");
    const to = new Date(lastDay.getTime() + DAY_MS);
    if (to.getTime() <= from.getTime()) throw new RangeError("The end date must not be before the start date.");
    if ((to.getTime() - from.getTime()) / DAY_MS > MAX_RANGE_DAYS) throw new RangeError(`Choose a range of at most ${MAX_RANGE_DAYS} days.`);
    return { from, to, preset: "custom" };
  }
  switch (q.preset) {
    case "7d": return { from: new Date(tomorrow.getTime() - 7 * DAY_MS), to: tomorrow, preset: "7d" };
    case "90d": return { from: new Date(tomorrow.getTime() - 90 * DAY_MS), to: tomorrow, preset: "90d" };
    case "ytd": return { from: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)), to: tomorrow, preset: "ytd" };
    default: return { from: new Date(tomorrow.getTime() - 30 * DAY_MS), to: tomorrow, preset: "30d" };
  }
}

/** Day buckets for a month or less, weeks for up to about six months, months beyond that. */
export function pickGranularity(r: DateRange): Granularity {
  const days = (r.to.getTime() - r.from.getTime()) / DAY_MS;
  return days <= 31 ? "day" : days <= 183 ? "week" : "month";
}

/** The start (UTC) of the bucket containing `d`: midnight, the Monday of the week, or the 1st of the month. */
export function bucketStart(d: Date, g: Granularity): Date {
  const day = startOfUtcDay(d);
  if (g === "day") return day;
  if (g === "month") return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const dow = (day.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(day.getTime() - dow * DAY_MS);
}

function nextBucket(d: Date, g: Granularity): Date {
  if (g === "day") return new Date(d.getTime() + DAY_MS);
  if (g === "week") return new Date(d.getTime() + 7 * DAY_MS);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}

/** Every bucket start that overlaps the range, so quiet periods show as zero instead of vanishing. */
export function buildBuckets(r: DateRange, g: Granularity): Date[] {
  const out: Date[] = [];
  for (let b = bucketStart(r.from, g); b.getTime() < r.to.getTime(); b = nextBucket(b, g)) out.push(b);
  return out;
}

export interface SeriesPoint {
  start: Date;
  value: number;
}

/** Counts events (optionally weighted) into the range's buckets. Events outside the range are ignored. */
export function countByBucket(r: DateRange, g: Granularity, events: (Date | { at: Date; n?: number })[]): SeriesPoint[] {
  const buckets = buildBuckets(r, g);
  const idx = new Map(buckets.map((b, i) => [b.getTime(), i]));
  const values = new Array<number>(buckets.length).fill(0);
  for (const e of events) {
    const at = e instanceof Date ? e : e.at;
    const n = e instanceof Date ? 1 : (e.n ?? 1);
    if (at.getTime() < r.from.getTime() || at.getTime() >= r.to.getTime()) continue;
    const i = idx.get(bucketStart(at, g).getTime());
    if (i !== undefined) values[i] += n;
  }
  return buckets.map((start, i) => ({ start, value: values[i] }));
}

export function bucketLabel(d: Date, g: Granularity): string {
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(d);
  if (g === "month") return f({ month: "short", year: "numeric" });
  if (g === "week") return `w/c ${f({ day: "numeric", month: "short" })}`;
  return f({ day: "numeric", month: "short" });
}

export const toDayString = (d: Date) => d.toISOString().slice(0, 10);
