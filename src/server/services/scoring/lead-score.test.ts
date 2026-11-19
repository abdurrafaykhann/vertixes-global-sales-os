import { describe, expect, it } from "vitest";
import { computeLeadScore, parseBreakdown, type ScoreInput } from "./lead-score";

const get = (b: ReturnType<typeof computeLeadScore>, key: string) => b.components.find((c) => c.key === key)!;

const full: ScoreInput = {
  company: { website: "https://a.com", industry: "Dentist", location: "Leeds, UK", description: "d" },
  contacts: [{ name: "Jo", email: "jo@a.com", phone: "1", linkedinUrl: "u", emailVerified: true, phoneVerified: true, emailMxStatus: "MX_FOUND", seniority: "DECISION_MAKER" }],
  campaign: { industry: "dentist", location: "Leeds" },
  ai: { score: 80, reasoning: "Good fit" },
};

describe("computeLeadScore", () => {
  it("a fully known, verified lead scores high with every component available", () => {
    const b = computeLeadScore(full);
    expect(get(b, "contactability").points).toBe(30);
    expect(get(b, "presence").points).toBe(15);
    expect(get(b, "completeness").points).toBe(15);
    expect(get(b, "industryFit").points).toBe(15);
    expect(get(b, "locationFit").points).toBe(10);
    expect(get(b, "ai").points).toBe(12);
    expect(b).toMatchObject({ earned: 97, assessableMax: 100, score: 97, confidence: "high" });
  });

  it("the components always sum to the earned total", () => {
    const b = computeLeadScore(full);
    expect(b.components.filter((c) => c.available).reduce((s, c) => s + c.points, 0)).toBe(b.earned);
  });

  it("verified contact data outscores the same data unverified", () => {
    const unverified = computeLeadScore({ ...full, contacts: [{ ...full.contacts[0], emailVerified: false, phoneVerified: false }] });
    expect(get(unverified, "contactability").points).toBeLessThan(get(computeLeadScore(full), "contactability").points);
    expect(get(unverified, "contactability").points).toBe(8 + 3 + 5 + 5);
  });

  it("an email whose domain can't receive mail earns nothing", () => {
    const b = computeLeadScore({ ...full, contacts: [{ email: "x@dead.example", emailMxStatus: "NO_MX" }] });
    expect(get(b, "contactability").points).toBe(0);
    expect(get(b, "contactability").detail).toContain("can't receive mail");
  });

  it("with no campaign or AI, those components are unavailable and the total is rescaled, not penalised", () => {
    const b = computeLeadScore({ ...full, campaign: null, ai: null });
    expect(["industryFit", "locationFit", "ai"].every((k) => !get(b, k).available)).toBe(true);
    expect(b.assessableMax).toBe(60);
    expect(b.score).toBe(100);
    expect(b.confidence).toBe("low");
  });

  it("an unknown industry is 'can't tell', not a mismatch", () => {
    const b = computeLeadScore({ ...full, company: { ...full.company, industry: null } });
    expect(get(b, "industryFit")).toMatchObject({ available: false, points: 0 });
  });

  it("partial industry overlap earns partial credit; a mismatch earns none", () => {
    expect(get(computeLeadScore({ ...full, campaign: { industry: "dental clinic" } }), "industryFit").points).toBe(0);
    expect(get(computeLeadScore({ ...full, company: { ...full.company, industry: "Dental clinic" }, campaign: { industry: "dental practice" } }), "industryFit").points).toBe(8);
    expect(get(computeLeadScore({ ...full, campaign: { industry: "plumber" } }), "industryFit").points).toBe(0);
  });

  it("an empty lead scores 0 and says what is missing, without crashing", () => {
    const b = computeLeadScore({ company: {}, contacts: [] });
    expect(b.score).toBe(0);
    expect(get(b, "contactability").detail).toContain("no email");
  });

  it("clamps an out-of-range AI score", () => {
    expect(get(computeLeadScore({ ...full, ai: { score: 400, reasoning: "x" } }), "ai").points).toBe(15);
  });

  it("the AI can move the score by at most 15 points of 100", () => {
    const lo = computeLeadScore({ ...full, ai: { score: 0, reasoning: "x" } }).score;
    const hi = computeLeadScore({ ...full, ai: { score: 100, reasoning: "x" } }).score;
    expect(hi - lo).toBeLessThanOrEqual(15);
  });
});

describe("parseBreakdown", () => {
  it("round-trips and rejects junk", () => {
    const b = computeLeadScore(full);
    expect(parseBreakdown(JSON.parse(JSON.stringify(b)))?.score).toBe(b.score);
    expect(parseBreakdown(null)).toBeNull();
    expect(parseBreakdown({ version: 2 })).toBeNull();
  });
});
