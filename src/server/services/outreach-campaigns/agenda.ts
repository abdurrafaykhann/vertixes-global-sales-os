/**
 * The follow-up calendar: scheduled follow-ups grouped by the local day they are due, so "what goes out
 * this week, and what needs my review first" is visible at a glance. Pure; the page supplies the rows.
 */
export interface AgendaItem {
  id: string;
  scheduledFor: Date;
  companyName: string;
  step: number;
  /** needs-review: drafted and waiting for you; approved: will go when due; drafting: not drafted yet. */
  state: "needs-review" | "approved" | "drafting" | "template";
  campaignName: string | null;
}

export interface AgendaDay {
  /** YYYY-MM-DD in the given time zone, or "overdue". */
  key: string;
  label: string;
  items: AgendaItem[];
}

function localDate(d: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function dayLabel(key: string, today: string, tomorrow: string, timeZone: string): string {
  if (key === today) return "Today";
  if (key === tomorrow) return "Tomorrow";
  const [y, m, d] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(Date.UTC(y, m - 1, d, 12))) + (timeZone ? "" : "");
}

export function buildAgenda(items: AgendaItem[], now: Date, timeZone: string, days = 14): AgendaDay[] {
  const today = localDate(now, timeZone);
  const tomorrow = localDate(new Date(now.getTime() + 24 * 60 * 60 * 1000), timeZone);
  const last = localDate(new Date(now.getTime() + days * 24 * 60 * 60 * 1000), timeZone);
  const groups = new Map<string, AgendaItem[]>();
  const overdue: AgendaItem[] = [];
  for (const it of [...items].sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())) {
    const key = localDate(it.scheduledFor, timeZone);
    if (key < today || it.scheduledFor.getTime() < now.getTime() - 60_000) {
      overdue.push(it);
      continue;
    }
    if (key > last) continue;
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  const out: AgendaDay[] = [];
  if (overdue.length) out.push({ key: "overdue", label: "Due now or overdue", items: overdue });
  for (const key of [...groups.keys()].sort()) out.push({ key, label: dayLabel(key, today, tomorrow, timeZone), items: groups.get(key)! });
  return out;
}
