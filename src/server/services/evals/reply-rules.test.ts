import { describe, expect, it } from "vitest";
import { DEFAULT_LEGAL_KEYWORDS, DEFAULT_ESCALATION_CONFIDENCE_THRESHOLD } from "../settings";
import { decideReply, detectUnsubscribe, extractReferrals, matchesLegalKeyword, mentionsPricing, stripQuoted, withBookingLink } from "../reply-rules";
import { GATES, MAX_FALSE_ALARM_RATE, runClassifierEval, type ClassifyFn } from "./classifier-eval";
import { GOLDEN_REPLIES } from "./golden-replies";

const settings = { legalKeywords: DEFAULT_LEGAL_KEYWORDS, confidenceThreshold: DEFAULT_ESCALATION_CONFIDENCE_THRESHOLD };

describe("stripQuoted", () => {
  it("keeps what the person wrote and drops quoted lines and anything after 'On … wrote:'", () => {
    const t = "Not interested.\n\n> pricing and liability\nOn Fri, 20 Nov 2026, Vertixes Sales wrote:\nstuff we sent about cost";
    expect(stripQuoted(t)).toBe("Not interested.");
  });
});

describe("pricing", () => {
  it.each(["What does it cost?", "Send a quote please", "what's the pricing", "How much?", "our budget is small", "any monthly fee?", "a ballpark figure"])("sees %s", (t) => {
    expect(mentionsPricing(t)).toBe(true);
  });
  it.each(["We'd like a demo", "Which systems do you support?", "Surprised by this", "Call me Thursday"])("does not fire on %s", (t) => {
    expect(mentionsPricing(t)).toBe(false);
  });
  it("ignores pricing words that only appear in the quoted original", () => {
    expect(mentionsPricing("No thanks.\n> we can discuss pricing")).toBe(false);
  });
});

describe("legal keywords match whole words, not substrings", () => {
  it("'sue' is not found inside 'issue', 'issues' or 'pursue'", () => {
    for (const t of ["We had an issue with it", "no issues at all", "we will pursue other options", "a tissue box"]) {
      expect(matchesLegalKeyword(t, DEFAULT_LEGAL_KEYWORDS)).toBeNull();
    }
  });
  it("but does find real ones, including common endings and phrases", () => {
    expect(matchesLegalKeyword("We may sue you", DEFAULT_LEGAL_KEYWORDS)).toBe("sue");
    expect(matchesLegalKeyword("they sued us last year", DEFAULT_LEGAL_KEYWORDS)).toBe("sue");
    expect(matchesLegalKeyword("Our lawyer will reply", DEFAULT_LEGAL_KEYWORDS)).toBe("lawyer");
    expect(matchesLegalKeyword("This is a cease and desist", DEFAULT_LEGAL_KEYWORDS)).toBe("cease and desist");
    expect(matchesLegalKeyword("GDPR question", DEFAULT_LEGAL_KEYWORDS)).toBe("gdpr");
  });
  it("is not fooled by regex characters in a keyword", () => {
    expect(matchesLegalKeyword("a.b", ["a.b"])).toBe("a.b");
    expect(matchesLegalKeyword("axb", ["a.b"])).toBeNull();
  });
});

describe("unsubscribe wording", () => {
  it.each([
    "Please unsubscribe me", "Remove me from your list", "Stop emailing us", "Take us off your mailing list", "do not contact us again",
    "I don't want any more emails", "This is spam, opt out", "STOP", "Leave us alone", "We no longer wish to receive your emails",
  ])("honours %s", (t) => {
    expect(detectUnsubscribe(t)).not.toBeNull();
  });
  it.each([
    "I'd stop and think about it", "We subscribe to a similar service", "Please don't unsubscribe us", "Can you remove the duplicate from the list?",
    "Stop by our clinic any time", "Do contact us next quarter",
  ])("leaves %s alone", (t) => {
    expect(detectUnsubscribe(t)).toBeNull();
  });
  it("honours a request even when the original is quoted below it", () => {
    expect(detectUnsubscribe("Please take me off.\n> Hello")).not.toBeNull();
  });
  it("does not act on 'unsubscribe' that only appears in our own quoted footer", () => {
    expect(detectUnsubscribe("Sounds interesting!\n> To unsubscribe, click here")).toBeNull();
  });
});

describe("decideReply", () => {
  const base = { legalKeywords: DEFAULT_LEGAL_KEYWORDS, confidenceThreshold: 60 };
  it("wording that asks to stop overrides a classifier that missed it", () => {
    const d = decideReply({ ...base, intent: "INTERESTED", confidence: 95, body: "Please remove me from your list" });
    expect(d).toMatchObject({ intent: "UNSUBSCRIBE", unsubscribe: true, escalate: false });
    expect(d.overriddenBy).toBeTruthy();
  });
  it("a pricing mention escalates whatever the classifier said", () => {
    expect(decideReply({ ...base, intent: "INTERESTED", confidence: 95, body: "Great, what's the price?" })).toMatchObject({ escalate: true, escalationReason: "Pricing question — requires human judgment." });
  });
  it("low confidence escalates", () => {
    expect(decideReply({ ...base, intent: "QUESTION", confidence: 40, body: "hmm" })).toMatchObject({ escalate: true });
  });
  it("a legal topic escalates even alongside a request to stop (the stop is still honoured)", () => {
    const d = decideReply({ ...base, intent: "UNSUBSCRIBE", confidence: 99, body: "Cease and desist. Stop emailing us." });
    expect(d).toMatchObject({ unsubscribe: true, escalate: true });
    expect(d.escalationReason).toContain("cease and desist");
  });
  it("an ordinary confident reply is left alone", () => {
    expect(decideReply({ ...base, intent: "INTERESTED", confidence: 90, body: "Sounds good, tell me more." })).toMatchObject({ escalate: false, unsubscribe: false });
  });
});

describe("referrals", () => {
  const none = { senderEmail: "jo@ely.example", ownEmails: ["sales@vertixes.example"] };
  it("finds an address with the name beside it, in each common form", () => {
    expect(extractReferrals("Please speak to Sam Lee, our practice manager, at sam.lee@ely.example.", none)).toEqual([{ email: "sam.lee@ely.example", name: null }]);
    expect(extractReferrals("Our director handles this: Priya Nair <priya@ely.example>.", none)).toEqual([{ email: "priya@ely.example", name: "Priya Nair" }]);
    expect(extractReferrals("Try Sam Lee (sam@ely.example) instead", none)).toEqual([{ email: "sam@ely.example", name: "Sam Lee" }]);
    expect(extractReferrals("Contact Sam Lee at sam@ely.example", none)[0]).toMatchObject({ email: "sam@ely.example", name: "Sam Lee" });
  });
  it("never invents a name: no name beside the address means none", () => {
    expect(extractReferrals("email accounts@ely.example about it", none)[0].name).toBeNull();
  });
  it("skips the sender, our own addresses, known contacts and anything in quoted text", () => {
    const text = "Reply from jo@ely.example, cc sales@vertixes.example and known@ely.example, new: new@ely.example\n> old@quoted.example";
    expect(extractReferrals(text, { ...none, knownEmails: ["known@ely.example"] }).map((r) => r.email)).toEqual(["new@ely.example"]);
  });
  it("caps how many it takes", () => {
    expect(extractReferrals("a@x.example b@x.example c@x.example", none, 2)).toHaveLength(2);
  });
});

describe("meeting hand-off", () => {
  it("adds the real booking link for meeting and demo requests only, once", () => {
    const url = "https://cal.example/vertixes";
    expect(withBookingLink("Happy to talk.", "REQUEST_MEETING", url)).toContain(url);
    expect(withBookingLink("Happy to show you.", "REQUEST_DEMO", url)).toContain(url);
    expect(withBookingLink("Thanks.", "QUESTION", url)).toBe("Thanks.");
    expect(withBookingLink("Book: " + url, "REQUEST_MEETING", url)).toBe("Book: " + url);
    expect(withBookingLink("Happy to talk.", "REQUEST_MEETING", null)).toBe("Happy to talk.");
  });
});

// ───────────────────────────── the evaluation harness on the golden set ─────────────────────────────

const oracle: ClassifyFn = async (text) => ({ intent: GOLDEN_REPLIES.find((c) => c.text === text)!.expected, confidence: 90 });
/** A classifier that never escalates and never recognises anything: only the deterministic rules can act. */
const rulesOnly: ClassifyFn = async () => ({ intent: "INTERESTED", confidence: 100 });

describe("golden set", () => {
  it("has unique ids and covers every critical behaviour", () => {
    expect(new Set(GOLDEN_REPLIES.map((c) => c.id)).size).toBe(GOLDEN_REPLIES.length);
    const n = (k: "price" | "legal" | "stop" | "calm") => GOLDEN_REPLIES.filter((c) => c.expect?.[k]).length;
    expect(n("price")).toBeGreaterThanOrEqual(8);
    expect(n("legal")).toBeGreaterThanOrEqual(6);
    expect(n("stop")).toBeGreaterThanOrEqual(10);
    expect(n("calm")).toBeGreaterThanOrEqual(15);
  });

  it("a perfect classifier passes every gate and scores 100% on intent", async () => {
    const r = await runClassifierEval(GOLDEN_REPLIES, oracle, settings);
    expect(r).toMatchObject({ passed: true, intentAccuracy: 1, priceRecall: 1, legalRecall: 1, stopRecall: 1 });
    expect(r.falseAlarmRate).toBeLessThanOrEqual(MAX_FALSE_ALARM_RATE);
  });

  it("the deterministic rules alone (no model help) still honour every request to stop and catch nearly all legal/pricing topics", async () => {
    const r = await runClassifierEval(GOLDEN_REPLIES, rulesOnly, settings);
    expect(r.stopRecall).toBe(1);
    expect(r.legalRecall).toBe(1);
    expect(r.priceRecall).toBeGreaterThanOrEqual(0.85);
    expect(r.falseAlarmRate).toBe(0); // and they never cry wolf on the "stay calm" cases
  });

  it("the gate has teeth: a model that misses what the rules can't catch fails the run", async () => {
    const r = await runClassifierEval(GOLDEN_REPLIES, rulesOnly, settings);
    // "What would this set us back?" has no pricing keyword, so only a competent model catches it.
    expect(r.misses).toContainEqual({ id: "pr-9", kind: "price" });
    expect(r.priceRecall).toBeLessThan(GATES.price);
    expect(r.passed).toBe(false);
  });

  it("a classifier that errors is scored as failing, not skipped", async () => {
    const r = await runClassifierEval(GOLDEN_REPLIES.slice(0, 10), async () => { throw new Error("model down"); }, settings);
    expect(r.errors).toBe(10);
    expect(r.intentAccuracy).toBe(0);
  });

  it("reports per-intent recall", async () => {
    const r = await runClassifierEval(GOLDEN_REPLIES, oracle, settings);
    expect(r.perIntent.UNSUBSCRIBE).toMatchObject({ recall: 1 });
    expect(Object.values(r.perIntent).reduce((s, e) => s + e.expected, 0)).toBe(GOLDEN_REPLIES.length);
  });
});
