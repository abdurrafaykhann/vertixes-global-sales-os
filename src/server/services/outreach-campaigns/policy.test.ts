import { describe, expect, it } from "vitest";
import {
  capRemaining, extractVariables, firstNameOf, isValidTimezone, isWithinSendWindow, nextWindowOpen, renderTemplate,
  startOfLocalDay, templateFingerprint, validateSteps, validateTemplate, validateWindow, type SendWindow, type StepInput,
} from "./policy";

const weekdays: SendWindow = { timezone: "Europe/London", days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 };
const at = (iso: string) => new Date(iso);

describe("send windows", () => {
  it("allows a weekday inside the local window and refuses outside it", () => {
    expect(isWithinSendWindow(at("2026-03-10T10:00:00Z"), weekdays)).toBe(true); // Tue 10:00 GMT
    expect(isWithinSendWindow(at("2026-03-10T08:59:00Z"), weekdays)).toBe(false); // opens 09:00
    expect(isWithinSendWindow(at("2026-03-10T16:59:00Z"), weekdays)).toBe(true);
    expect(isWithinSendWindow(at("2026-03-10T17:00:00Z"), weekdays)).toBe(false); // closes at 17:00 (exclusive)
  });
  it("refuses weekends", () => {
    expect(isWithinSendWindow(at("2026-03-14T11:00:00Z"), weekdays)).toBe(false); // Saturday
  });
  it("uses the campaign's time zone, not the server's", () => {
    const ny: SendWindow = { ...weekdays, timezone: "America/New_York" };
    expect(isWithinSendWindow(at("2026-03-10T14:00:00Z"), ny)).toBe(true); // 10:00 EDT... but DST starts Mar 8 2026
    expect(isWithinSendWindow(at("2026-03-10T14:00:00Z"), weekdays)).toBe(true); // 14:00 GMT also in window
    expect(isWithinSendWindow(at("2026-03-10T09:30:00Z"), ny)).toBe(false); // 05:30 in New York
  });
  it("follows daylight saving: 09:00 London is 08:00 UTC in summer", () => {
    expect(isWithinSendWindow(at("2026-07-08T08:00:00Z"), weekdays)).toBe(true);
    expect(isWithinSendWindow(at("2026-07-08T07:59:00Z"), weekdays)).toBe(false);
  });
  it("nextWindowOpen: now if inside, otherwise the next opening", () => {
    const inside = at("2026-03-10T10:00:00Z");
    expect(nextWindowOpen(inside, weekdays)).toEqual(inside);
    expect(nextWindowOpen(at("2026-03-10T18:30:00Z"), weekdays)).toEqual(at("2026-03-11T09:00:00Z")); // Tue evening -> Wed 09:00
    expect(nextWindowOpen(at("2026-03-13T18:00:00Z"), weekdays)).toEqual(at("2026-03-16T09:00:00Z")); // Fri evening -> Mon 09:00
  });
  it("nextWindowOpen handles half-hour offset zones exactly", () => {
    const india: SendWindow = { timezone: "Asia/Kolkata", days: [0, 1, 2, 3, 4, 5, 6], startHour: 9, endHour: 17 };
    expect(nextWindowOpen(at("2026-03-10T00:00:00Z"), india)).toEqual(at("2026-03-10T03:30:00Z")); // 09:00 IST
  });
  it("startOfLocalDay is local midnight", () => {
    expect(startOfLocalDay(at("2026-03-10T15:42:10Z"), "Europe/London")).toEqual(at("2026-03-10T00:00:00Z"));
    expect(startOfLocalDay(at("2026-07-08T15:42:10Z"), "Europe/London")).toEqual(at("2026-07-07T23:00:00Z"));
  });
  it("validates windows", () => {
    expect(validateWindow(weekdays)).toEqual([]);
    expect(validateWindow({ ...weekdays, timezone: "Mars/Olympus" })[0]).toContain("not a valid time zone");
    expect(validateWindow({ ...weekdays, days: [] })).toContain("Choose at least one day to send on.");
    expect(validateWindow({ ...weekdays, startHour: 17, endHour: 9 })).toContain("The window must close after it opens.");
    expect(isValidTimezone("UTC")).toBe(true);
  });
});

describe("templates", () => {
  it("only the whitelisted variables are allowed", () => {
    expect(validateTemplate("Hi {{firstName}}, about {{companyName}}")).toEqual([]);
    expect(validateTemplate("Hi {{firstName}} {{revenue}}")[0]).toContain("{{revenue}}");
    expect(validateTemplate("Hi {firstName}")[0]).toContain("stray");
    expect(extractVariables("{{ firstName }} {{firstName}} {{companyName}}")).toEqual(["firstName", "companyName"]);
  });
  it("renders real values", () => {
    expect(renderTemplate("Hi {{firstName}} at {{companyName}}", { firstName: "Jo", companyName: "Acme" })).toEqual({ ok: true, text: "Hi Jo at Acme" });
  });
  it("a missing variable is a failure, never a blank or a guess", () => {
    expect(renderTemplate("Hi {{firstName}}", { firstName: null })).toEqual({ ok: false, missing: ["firstName"] });
    expect(renderTemplate("Hi {{firstName}}", { firstName: "  " })).toEqual({ ok: false, missing: ["firstName"] });
  });
  it("firstNameOf only uses a real name", () => {
    expect(firstNameOf("Dr Jo Bloggs")).toBe("Jo");
    expect(firstNameOf("Jo Bloggs")).toBe("Jo");
    expect(firstNameOf("General Contact")).toBeNull();
    expect(firstNameOf("")).toBeNull();
    expect(firstNameOf(null)).toBeNull();
  });
  it("editing a template changes its fingerprint (invalidating any approval)", () => {
    expect(templateFingerprint("a", "b")).toBe(templateFingerprint("a", "b"));
    expect(templateFingerprint("a", "b")).not.toBe(templateFingerprint("a", "c"));
    expect(templateFingerprint("ab", "c")).not.toBe(templateFingerprint("a", "bc"));
  });
});

describe("validateSteps", () => {
  const first: StepInput = { stepIndex: 0, dayOffset: 0, approvalMode: "REVIEW_EACH" };
  const tpl: StepInput = { stepIndex: 1, dayOffset: 3, approvalMode: "PRE_APPROVED_TEMPLATE", subjectTemplate: "Re: {{companyName}}", bodyTemplate: "Hi {{firstName}}" };

  it("accepts a valid sequence", () => {
    expect(validateSteps([first, tpl, { stepIndex: 2, dayOffset: 7, approvalMode: "REVIEW_EACH" }])).toEqual([]);
  });
  it("the first email can never be pre-approved or templated", () => {
    expect(validateSteps([{ ...first, approvalMode: "PRE_APPROVED_TEMPLATE" }])).toContain("The first email is always reviewed before it is sent; it cannot be pre-approved.");
    expect(validateSteps([{ ...first, bodyTemplate: "x" }]).join(" ")).toContain("does not use a template");
  });
  it("a pre-approved step needs both templates, using allowed variables", () => {
    expect(validateSteps([first, { ...tpl, bodyTemplate: "" }]).join(" ")).toContain("needs both a subject and a body");
    expect(validateSteps([first, { ...tpl, bodyTemplate: "Hi {{ceoName}}" }]).join(" ")).toContain("{{ceoName}}");
  });
  it("templates on a reviewed step are rejected (they would be ignored, silently)", () => {
    expect(validateSteps([first, { stepIndex: 1, dayOffset: 3, approvalMode: "REVIEW_EACH", bodyTemplate: "x" }]).join(" ")).toContain("only apply to pre-approved");
  });
  it("steps must be contiguous, ordered and bounded", () => {
    expect(validateSteps([first, { ...tpl, stepIndex: 2 }]).join(" ")).toContain("without gaps");
    expect(validateSteps([first, { ...tpl, dayOffset: 0 }]).join(" ")).toContain("must come after");
    expect(validateSteps([])).toEqual(["A campaign needs at least one step."]);
    const many = Array.from({ length: 7 }, (_, i): StepInput => ({ stepIndex: i, dayOffset: i * 2, approvalMode: "REVIEW_EACH" }));
    expect(validateSteps(many).join(" ")).toContain("at most 6");
  });
});

describe("caps", () => {
  it("never goes negative", () => {
    expect(capRemaining(3, 20)).toBe(17);
    expect(capRemaining(25, 20)).toBe(0);
  });
});
