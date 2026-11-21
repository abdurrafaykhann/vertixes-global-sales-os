import { describe, expect, it } from "vitest";
import { buildUsageReport, percentile, priceFor, runCostMinor, type PriceTable, type RunLike } from "./ai-cost";
import { csvCell, toCsv } from "./csv";
import { DAY_MS, RangeError, bucketStart, buildBuckets, countByBucket, pickGranularity, resolveRange, toDayString } from "./range";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe("resolveRange", () => {
  const now = new Date("2026-03-15T13:45:00Z");
  it("presets end at the end of today (exclusive end = tomorrow 00:00 UTC)", () => {
    const r = resolveRange({ preset: "7d" }, now);
    expect(toDayString(r.from)).toBe("2026-03-09");
    expect(r.to.toISOString()).toBe("2026-03-16T00:00:00.000Z");
    expect((r.to.getTime() - r.from.getTime()) / DAY_MS).toBe(7);
  });
  it("defaults to 30 days and supports ytd", () => {
    expect(resolveRange({}, now).preset).toBe("30d");
    expect(toDayString(resolveRange({ preset: "ytd" }, now).from)).toBe("2026-01-01");
  });
  it("custom range treats both dates as inclusive", () => {
    const r = resolveRange({ from: "2026-03-01", to: "2026-03-31" });
    expect(r.from.toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-04-01T00:00:00.000Z");
  });
  it("rejects malformed, impossible, reversed and over-long ranges", () => {
    expect(() => resolveRange({ from: "2026-3-1", to: "2026-03-31" })).toThrow(RangeError);
    expect(() => resolveRange({ from: "2026-02-30", to: "2026-03-31" })).toThrow(RangeError);
    expect(() => resolveRange({ from: "2026-03-10", to: "2026-03-01" })).toThrow(RangeError);
    expect(() => resolveRange({ from: "2024-01-01", to: "2026-01-01" })).toThrow(/at most/);
    expect(() => resolveRange({ from: "2026-03-01" })).toThrow(RangeError);
  });
});

describe("buckets", () => {
  it("picks granularity by length", () => {
    expect(pickGranularity({ from: d("2026-03-01"), to: d("2026-04-01") })).toBe("day"); // 31 days
    expect(pickGranularity({ from: d("2026-03-01"), to: d("2026-04-02") })).toBe("week"); // 32 days
    expect(pickGranularity({ from: d("2026-01-01"), to: d("2026-07-03") })).toBe("week"); // exactly 183 days
    expect(pickGranularity({ from: d("2026-01-01"), to: d("2026-07-04") })).toBe("month"); // 184 days
  });
  it("week buckets start on Monday and month buckets on the 1st", () => {
    expect(toDayString(bucketStart(d("2026-03-15"), "week"))).toBe("2026-03-09"); // Sunday -> prior Monday
    expect(toDayString(bucketStart(d("2026-03-09"), "week"))).toBe("2026-03-09");
    expect(toDayString(bucketStart(d("2026-03-31"), "month"))).toBe("2026-03-01");
  });
  it("includes empty buckets so quiet days show as zero", () => {
    const r = { from: d("2026-03-01"), to: d("2026-03-04") };
    expect(buildBuckets(r, "day").map(toDayString)).toEqual(["2026-03-01", "2026-03-02", "2026-03-03"]);
  });
  it("counts hand-computed events and respects the half-open boundaries", () => {
    const r = { from: d("2026-03-01"), to: d("2026-03-04") };
    const pts = countByBucket(r, "day", [
      new Date("2026-02-28T23:59:59.999Z"), // before: ignored
      new Date("2026-03-01T00:00:00.000Z"), // first instant: counted
      new Date("2026-03-01T23:59:59.999Z"),
      new Date("2026-03-03T12:00:00Z"),
      { at: new Date("2026-03-03T13:00:00Z"), n: 3 },
      new Date("2026-03-04T00:00:00.000Z"), // `to` itself: excluded
    ]);
    expect(pts.map((p) => p.value)).toEqual([2, 0, 4]);
  });
  it("adjacent ranges never double count an instant", () => {
    const edge = new Date("2026-03-04T00:00:00.000Z");
    const a = countByBucket({ from: d("2026-03-01"), to: d("2026-03-04") }, "day", [edge]).reduce((s, p) => s + p.value, 0);
    const b = countByBucket({ from: d("2026-03-04"), to: d("2026-03-07") }, "day", [edge]).reduce((s, p) => s + p.value, 0);
    expect(a + b).toBe(1);
  });
  it("a week range that starts mid-week still buckets into whole weeks", () => {
    const r = { from: d("2026-03-11"), to: d("2026-03-20") }; // Wed..Thu
    expect(buildBuckets(r, "week").map(toDayString)).toEqual(["2026-03-09", "2026-03-16"]);
  });
});

describe("csv", () => {
  it("quotes commas, quotes and newlines (RFC 4180)", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell("plain")).toBe("plain");
  });
  it("neutralises formula injection in text but leaves real numbers alone", () => {
    for (const evil of ["=HYPERLINK(\"http://x\")", "+1+1", "-2+3", "@SUM(A1)", "\t=1", "\r=1"]) {
      expect(csvCell(evil).replace(/^"/, "")).toMatch(/^'/);
    }
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell("-5 units")).toBe("'-5 units");
  });
  it("renders null/undefined empty, dates ISO, booleans as words", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(new Date("2026-03-01T00:00:00Z"))).toBe("2026-03-01T00:00:00.000Z");
    expect(csvCell(true)).toBe("true");
  });
  it("writes a BOM, CRLF line endings and a header row", () => {
    const out = toCsv(["A", "B"], [[1, "x"], [2, "y,z"]]);
    expect(out).toBe('﻿A,B\r\n1,x\r\n2,"y,z"\r\n');
  });
});

describe("AI cost", () => {
  const table: PriceTable = {
    "groq/llama": { inputPerMillion: 100, outputPerMillion: 200, currency: "GBP" },
    openai: { inputPerMillion: 1000, outputPerMillion: 2000, currency: "GBP" },
  };
  const run = (o: Partial<RunLike>): RunLike => ({ task: "DRAFT", provider: "groq", model: "llama", status: "SUCCESS", promptTokens: 1_000_000, completionTokens: 500_000, latencyMs: 100, ...o });

  it("prefers provider/model over the provider-wide price", () => {
    expect(priceFor(table, "groq", "llama")?.inputPerMillion).toBe(100);
    expect(priceFor(table, "openai", "anything")?.inputPerMillion).toBe(1000);
    expect(priceFor(table, "groq", "other")).toBeNull();
  });
  it("computes cost by hand: 1M in * 100 + 0.5M out * 200 = 200 minor units", () => {
    expect(runCostMinor(run({}), table)).toBe(200);
  });
  it("returns null (not zero) when unpriced or token counts are unknown", () => {
    expect(runCostMinor(run({ provider: "mystery" }), table)).toBeNull();
    expect(runCostMinor(run({ promptTokens: null }), table)).toBeNull();
  });
  it("nearest-rank percentile", () => {
    expect(percentile([], 95)).toBeNull();
    expect(percentile([10, 20, 30, 40], 50)).toBe(20);
    expect(percentile([10, 20, 30, 40], 95)).toBe(40);
    expect(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 95)).toBe(95);
  });
  it("totals, groups, counts failures and flags partial cost", () => {
    const rep = buildUsageReport([run({}), run({ latencyMs: 300, status: "FAILED" }), run({ provider: "mystery", model: null, latencyMs: 200 })], table);
    expect(rep.total.calls).toBe(3);
    expect(rep.total.failures).toBe(1);
    expect(rep.total.costMinor).toBe(400); // two priced runs x 200
    expect(rep.total.unpricedCalls).toBe(1);
    expect(rep.costIsPartial).toBe(true);
    expect(rep.total.avgLatencyMs).toBe(200);
    expect(rep.byProvider.map((r) => r.key)).toEqual(["groq/llama", "mystery"]);
    expect(rep.currency).toBe("GBP");
  });
  it("an empty period has no averages and is not partial", () => {
    const rep = buildUsageReport([], table);
    expect(rep.total.calls).toBe(0);
    expect(rep.total.avgLatencyMs).toBeNull();
    expect(rep.costIsPartial).toBe(false);
  });
});
