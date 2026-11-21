import { describe, expect, it } from "vitest";
import { buildAgenda, type AgendaItem } from "./agenda";
import { BACKOFF_MS, classifySendError, decideRetry, MAX_ATTEMPTS } from "./retry-policy";

const item = (id: string, iso: string, over: Partial<AgendaItem> = {}): AgendaItem => ({
  id, scheduledFor: new Date(iso), companyName: `Co ${id}`, step: 1, state: "approved", campaignName: null, ...over,
});

describe("buildAgenda", () => {
  const now = new Date("2026-03-10T10:00:00Z");

  it("groups by local day, labels today and tomorrow, and orders by time", () => {
    const days = buildAgenda([item("b", "2026-03-11T15:00:00Z"), item("a", "2026-03-10T14:00:00Z"), item("c", "2026-03-11T09:00:00Z"), item("d", "2026-03-13T09:00:00Z")], now, "UTC");
    expect(days.map((d) => d.label)).toEqual(["Today", "Tomorrow", "Fri 13 Mar"]);
    expect(days[1].items.map((i) => i.id)).toEqual(["c", "b"]);
  });

  it("uses the time zone's day, not UTC's", () => {
    // 23:30 UTC on the 10th is already the 11th in Tokyo.
    const days = buildAgenda([item("x", "2026-03-10T23:30:00Z")], now, "Asia/Tokyo");
    expect(days[0].label).toBe("Tomorrow");
  });

  it("puts anything already due in its own 'due now or overdue' group first", () => {
    const days = buildAgenda([item("late", "2026-03-08T09:00:00Z"), item("soon", "2026-03-10T12:00:00Z")], now, "UTC");
    expect(days.map((d) => d.key)).toEqual(["overdue", "2026-03-10"]);
    expect(days[0].items[0].id).toBe("late");
  });

  it("leaves out anything beyond the window and omits empty days", () => {
    const days = buildAgenda([item("far", "2026-04-20T09:00:00Z"), item("near", "2026-03-12T09:00:00Z")], now, "UTC", 14);
    expect(days.flatMap((d) => d.items.map((i) => i.id))).toEqual(["near"]);
  });

  it("an empty agenda is an empty list", () => {
    expect(buildAgenda([], now, "UTC")).toEqual([]);
  });
});

describe("classifySendError", () => {
  const e = (props: Record<string, unknown>) => Object.assign(new Error("boom"), props);
  it("a server's permanent refusal fails now", () => {
    expect(classifySendError(e({ responseCode: 550 }))).toBe("permanent");
    expect(classifySendError(e({ code: "EENVELOPE" }))).toBe("permanent");
  });
  it("'nothing wrong with this message' waits without spending an attempt", () => {
    expect(classifySendError(e({ name: "EmailProviderNotConfiguredError" }))).toBe("unavailable");
    expect(classifySendError(e({ name: "EmailAccountsExhaustedError" }))).toBe("unavailable");
    expect(classifySendError(e({ code: "EAUTH" }))).toBe("unavailable");
  });
  it("network trouble and temporary SMTP codes are retried", () => {
    expect(classifySendError(e({ code: "ETIMEDOUT" }))).toBe("transient");
    expect(classifySendError(e({ code: "ECONNRESET" }))).toBe("transient");
    expect(classifySendError(e({ responseCode: 451 }))).toBe("transient");
    expect(classifySendError("weird")).toBe("transient");
  });
});

describe("decideRetry", () => {
  const now = new Date("2026-03-10T10:00:00Z");
  it("backs off 15 minutes, then an hour, then gives up after the last attempt", () => {
    expect(decideRetry(1, now)).toEqual({ action: "retry", scheduledFor: new Date(now.getTime() + BACKOFF_MS[0]) });
    expect(decideRetry(2, now)).toEqual({ action: "retry", scheduledFor: new Date(now.getTime() + BACKOFF_MS[1]) });
    expect(decideRetry(MAX_ATTEMPTS, now)).toEqual({ action: "fail" });
    expect(decideRetry(MAX_ATTEMPTS + 2, now)).toEqual({ action: "fail" });
  });
  it("the delays only grow", () => {
    expect(BACKOFF_MS[0] < BACKOFF_MS[1] && BACKOFF_MS[1] < BACKOFF_MS[2]).toBe(true);
  });
});
