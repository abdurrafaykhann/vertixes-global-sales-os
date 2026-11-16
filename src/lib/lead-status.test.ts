import { describe, expect, it } from "vitest";
import { LEAD_STATUS_LABELS, leadStatusLabel, leadStatusTone } from "./lead-status";

describe("leadStatusTone", () => {
  it("gives every known status a tone, so none silently falls back", () => {
    for (const status of Object.keys(LEAD_STATUS_LABELS)) {
      expect(leadStatusTone(status), status).toBeDefined();
    }
  });

  it("LOST is the only danger status", () => {
    const dangers = Object.keys(LEAD_STATUS_LABELS).filter((s) => leadStatusTone(s) === "danger");
    expect(dangers).toEqual(["LOST"]);
  });

  it("won and momentum statuses read as positive", () => {
    expect(leadStatusTone("WON")).toBe("success");
    expect(leadStatusTone("MEETING")).toBe("success");
    expect(leadStatusTone("NEW")).toBe("neutral");
  });

  it("an unknown status falls back to neutral rather than guessing", () => {
    expect(leadStatusTone("SOMETHING_NEW")).toBe("neutral");
    expect(leadStatusLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW");
  });
});
