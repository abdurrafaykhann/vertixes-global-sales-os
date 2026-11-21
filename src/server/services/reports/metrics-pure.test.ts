import { describe, expect, it } from "vitest";
import { computeFunnel, computePipeline, performanceBy, rate, type DealFact, type OutreachFact } from "./metrics";

const none = { researched: false, outreachSent: false, replied: false, meeting: false, won: false };
const d = (s: string) => new Date(s);

describe("computeFunnel (hand-computed)", () => {
  it("counts a lead at every stage it reached or passed, so the funnel is monotonic", () => {
    const f = computeFunnel([
      { ...none }, // added only
      { ...none, researched: true },
      { ...none, outreachSent: true }, // implies researched
      { ...none, replied: true }, // implies emailed + researched
      { ...none, meeting: true }, // implies replied...
      { ...none, won: true }, // implies everything
    ]);
    expect(f.map((s) => s.count)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(f[1].fromPrevious).toBeCloseTo(5 / 6);
    expect(f[3].fromPrevious).toBeCloseTo(3 / 4);
    expect(f[5].fromStart).toBeCloseTo(1 / 6);
    for (const s of f.slice(1)) expect(s.fromPrevious!).toBeLessThanOrEqual(1);
  });
  it("an empty cohort has no rates rather than NaN", () => {
    const f = computeFunnel([]);
    expect(f.every((s) => s.count === 0)).toBe(true);
    expect(f.every((s) => s.fromStart === null && (s.fromPrevious === null))).toBe(true);
  });
});

describe("performanceBy (hand-computed)", () => {
  const fact = (o: Partial<OutreachFact>): OutreachFact => ({ angle: "a", framework: null, emailAccountId: null, campaignId: null, bounced: false, replied: false, unsubscribed: false, autoReplied: false, meeting: false, ...o });
  it("groups, computes rates over sent, sorts by volume and drops null keys", () => {
    const rows = performanceBy(
      [fact({ angle: "x", replied: true, meeting: true }), fact({ angle: "x", bounced: true }), fact({ angle: "x" }), fact({ angle: "x", replied: true }), fact({ angle: "y", replied: true }), fact({ angle: null })],
      (f) => f.angle,
    );
    expect(rows.map((r) => r.key)).toEqual(["x", "y"]);
    expect(rows[0]).toMatchObject({ sent: 4, replied: 2, bounced: 1, meetings: 1 });
    expect(rows[0].replyRate).toBe(0.5);
    expect(rows[0].bounceRate).toBe(0.25);
    expect(rows[0].meetingRate).toBe(0.25);
    expect(rows[1].replyRate).toBe(1);
  });
  it("rate() of nothing is null, not zero", () => {
    expect(rate(0, 0)).toBeNull();
    expect(rate(0, 5)).toBe(0);
  });
});

describe("computePipeline (hand-computed)", () => {
  const range = { from: d("2026-03-01T00:00:00Z"), to: d("2026-04-01T00:00:00Z") };
  const now = d("2026-03-20T00:00:00Z");
  const deals: DealFact[] = [
    // opened 1 Mar, qualified 3 Mar (2 days in NEW), won 8 Mar (5 days in QUALIFIED... stage names below)
    { stage: "WON", valueMinor: 100_000, createdAt: d("2026-03-01T00:00:00Z"), closedAt: d("2026-03-08T00:00:00Z"), history: [
      { fromStage: null, toStage: "QUALIFYING", changedAt: d("2026-03-01T00:00:00Z") },
      { fromStage: "QUALIFYING", toStage: "WON", changedAt: d("2026-03-08T00:00:00Z") },
    ] },
    { stage: "LOST", valueMinor: 50_000, createdAt: d("2026-03-02T00:00:00Z"), closedAt: d("2026-03-05T00:00:00Z"), history: [
      { fromStage: null, toStage: "QUALIFYING", changedAt: d("2026-03-02T00:00:00Z") },
      { fromStage: "QUALIFYING", toStage: "LOST", changedAt: d("2026-03-05T00:00:00Z") },
    ] },
    // opened before the range, won inside it: counts as won, not as created
    { stage: "WON", valueMinor: 20_000, createdAt: d("2026-02-20T00:00:00Z"), closedAt: d("2026-03-10T00:00:00Z"), history: [] },
    // still open
    { stage: "QUALIFYING", valueMinor: null, createdAt: d("2026-03-10T00:00:00Z"), closedAt: null, history: [{ fromStage: null, toStage: "QUALIFYING", changedAt: d("2026-03-10T00:00:00Z") }] },
  ];
  const p = computePipeline(deals, range, now);
  it("counts opened/won/lost by the date each happened in the range", () => {
    expect(p.created).toEqual({ count: 3, valueMinor: 150_000 });
    expect(p.won).toEqual({ count: 2, valueMinor: 120_000 });
    expect(p.lost.count).toBe(1);
    expect(p.winRate).toBeCloseTo(2 / 3);
  });
  it("averages days in stage over deals opened in the range, with the open deal measured to now", () => {
    const neu = p.avgDaysInStage.find((s) => s.stage === "QUALIFYING")!;
    // 7 days (deal 1), 3 days (deal 2), 10 days to now (open deal) => 20/3
    expect(neu.deals).toBe(3);
    expect(neu.days).toBeCloseTo(20 / 3);
  });
  it("no deals means no win rate", () => {
    expect(computePipeline([], range, now).winRate).toBeNull();
  });
});
