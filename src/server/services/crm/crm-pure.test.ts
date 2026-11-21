import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "./lead-pages";
import { groupDuplicates, normalizeCompanyName, type DuplicateCandidate } from "./duplicates";
import { formatMoney, STAGE_ORDER, summarizePipeline, timeInStage } from "./deals";
import { isOverdue } from "./tasks-notes";
import { viewQuerySchema } from "./saved-views";
import { COMPANY_CHILD_MODELS, LEAD_CHILD_MODELS } from "./merge";

describe("cursors", () => {
  it("round-trip, and anything malformed is rejected rather than trusted", () => {
    const c = { v: "2026-03-10T10:00:00.000Z", id: "abc" };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
    expect(decodeCursor(encodeCursor({ v: null, id: "x" }))).toEqual({ v: null, id: "x" });
    expect(decodeCursor(encodeCursor({ v: 42, id: "x" }))).toEqual({ v: 42, id: "x" });
    expect(decodeCursor("not-base64-json")).toBeNull();
    expect(decodeCursor(Buffer.from('{"id":5}').toString("base64url"))).toBeNull();
    expect(decodeCursor(Buffer.from('{"id":"a","v":{"x":1}}').toString("base64url"))).toBeNull();
    expect(decodeCursor(null)).toBeNull();
    expect(decodeCursor("")).toBeNull();
  });
});

describe("duplicate detection", () => {
  const c = (id: string, name: string, domain: string | null, day: number): DuplicateCandidate => ({ id, name, domain, createdAt: new Date(2026, 0, day), isDemo: false, leads: 1, contacts: 1 });

  it("normalises names: case, punctuation, accents and legal suffixes don't matter", () => {
    expect(normalizeCompanyName("Acme Ltd.")).toBe("acme");
    expect(normalizeCompanyName("ACME LIMITED")).toBe("acme");
    expect(normalizeCompanyName("The Café & Co")).toBe("cafe and");
    expect(normalizeCompanyName("Smith & Sons, Inc")).toBe("smith and sons");
  });

  it("groups by shared domain (www and scheme ignored), oldest first", () => {
    const g = groupDuplicates([c("b", "Acme Dental", "https://www.acme.example/", 5), c("a", "Acme", "acme.example", 1), c("z", "Other", "other.example", 2)]);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ reason: "domain", key: "acme.example" });
    expect(g[0].companies.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("groups by normalised name when there's no shared domain, and never double-groups a company", () => {
    const g = groupDuplicates([c("1", "Ely Dental Ltd", null, 1), c("2", "ely dental", "ely.example", 2), c("3", "Ely Dental Limited", null, 3), c("4", "Different Co", null, 4)]);
    expect(g).toHaveLength(1);
    expect(g[0].reason).toBe("name");
    expect(g[0].companies.map((x) => x.id)).toEqual(["1", "2", "3"]);
  });

  it("does not guess: similar-but-different names and one-letter names are left alone", () => {
    expect(groupDuplicates([c("1", "Acme Dental", null, 1), c("2", "Acme Dentistry", null, 2), c("3", "A", null, 3), c("4", "a.", null, 4)])).toEqual([]);
  });
});

describe("deals", () => {
  const t = (iso: string) => new Date(iso);
  it("time in stage is computed from the history, summing repeat visits and counting the current stage up to now", () => {
    const d = timeInStage(
      [
        { fromStage: null, toStage: "QUALIFYING", changedAt: t("2026-03-01T00:00:00Z") },
        { fromStage: "QUALIFYING", toStage: "PROPOSAL", changedAt: t("2026-03-03T00:00:00Z") },
        { fromStage: "PROPOSAL", toStage: "QUALIFYING", changedAt: t("2026-03-04T00:00:00Z") },
        { fromStage: "QUALIFYING", toStage: "PROPOSAL", changedAt: t("2026-03-05T00:00:00Z") },
      ],
      t("2026-03-08T00:00:00Z"),
    );
    const day = 86_400_000;
    expect(d.find((x) => x.stage === "QUALIFYING")).toMatchObject({ ms: 2 * day + 1 * day, current: false });
    expect(d.find((x) => x.stage === "PROPOSAL")).toMatchObject({ ms: 1 * day + 3 * day, current: true });
  });

  it("an out-of-order history is sorted first, and an empty one is empty", () => {
    expect(timeInStage([], new Date())).toEqual([]);
    const d = timeInStage(
      [
        { fromStage: "QUALIFYING", toStage: "WON", changedAt: t("2026-03-02T00:00:00Z") },
        { fromStage: null, toStage: "QUALIFYING", changedAt: t("2026-03-01T00:00:00Z") },
      ],
      t("2026-03-09T00:00:00Z"),
    );
    expect(d.find((x) => x.stage === "QUALIFYING")?.ms).toBe(86_400_000);
  });

  it("summarises the pipeline with a win rate only once something has closed", () => {
    expect(summarizePipeline([{ stage: "QUALIFYING", valueMinor: 100_00 }]).winRate).toBeNull();
    const s = summarizePipeline([
      { stage: "QUALIFYING", valueMinor: 1000 }, { stage: "PROPOSAL", valueMinor: null }, { stage: "NEGOTIATION", valueMinor: 500 },
      { stage: "WON", valueMinor: 2000 }, { stage: "WON", valueMinor: 3000 }, { stage: "LOST", valueMinor: 700 },
    ]);
    expect(s).toMatchObject({ openCount: 3, openValueMinor: 1500, wonCount: 2, wonValueMinor: 5000, lostCount: 1 });
    expect(s.winRate).toBeCloseTo(2 / 3);
    expect(s.byStage.map((b) => b.stage)).toEqual(STAGE_ORDER);
  });

  it("formats money from whole minor units and says plainly when there is no value", () => {
    expect(formatMoney(123456)).toBe("£1,234.56");
    expect(formatMoney(null)).toBe("No value set");
    expect(formatMoney(5000, "USD")).toContain("50.00");
  });
});

describe("tasks and views", () => {
  const now = new Date("2026-03-10T10:00:00Z");
  it("a task is overdue only when it is open and past due", () => {
    expect(isOverdue({ doneAt: null, dueAt: new Date("2026-03-09T00:00:00Z") }, now)).toBe(true);
    expect(isOverdue({ doneAt: now, dueAt: new Date("2026-03-09T00:00:00Z") }, now)).toBe(false);
    expect(isOverdue({ doneAt: null, dueAt: new Date("2026-03-11T00:00:00Z") }, now)).toBe(false);
    expect(isOverdue({ doneAt: null, dueAt: null }, now)).toBe(false);
  });
  it("saved-view queries reject unknown sort keys and out-of-range values", () => {
    expect(viewQuerySchema.safeParse({ sortBy: "leadScore", sortDir: "desc", minLeadScore: 50 }).success).toBe(true);
    expect(viewQuerySchema.safeParse({ sortBy: "passwordHash" }).success).toBe(false);
    expect(viewQuerySchema.safeParse({ minLeadScore: 500 }).success).toBe(false);
  });
});

describe("merge covers every table that points at a company (structural guard)", () => {
  it("the discovered list is exactly the reviewed one, so a new table forces a conscious decision", () => {
    expect([...COMPANY_CHILD_MODELS].sort()).toEqual(
      ["Activity", "ClientReport", "Contact", "Conversation", "Deal", "Lead", "Meeting", "Note", "Opportunity", "Outreach", "Problem", "ResearchReport", "SolutionMatch", "Task", "WebsiteAudit", "WebsiteConcept", "WorkflowRun"].sort(),
    );
    expect([...LEAD_CHILD_MODELS].sort()).toEqual(["Activity", "Conversation", "Deal", "Meeting", "Note", "Opportunity", "Outreach", "Task", "WebsiteConcept", "WorkflowRun"].sort());
  });
});
