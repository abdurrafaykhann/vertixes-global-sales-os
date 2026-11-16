import { describe, expect, it } from "vitest";
import { buildLeadOrderBy } from "./leads";

describe("buildLeadOrderBy", () => {
  it("defaults to newest first", () => {
    expect(buildLeadOrderBy()).toEqual({ createdAt: "desc" });
  });

  it("createdAt is non-null so it needs no null handling", () => {
    expect(buildLeadOrderBy("createdAt", "asc")).toEqual({ createdAt: "asc" });
  });

  it.each(["leadScore", "aiOpportunityScore", "websiteScore"] as const)(
    "%s sorts unscored leads last in both directions",
    (col) => {
      expect(buildLeadOrderBy(col, "desc")).toEqual({ [col]: { sort: "desc", nulls: "last" } });
      expect(buildLeadOrderBy(col, "asc")).toEqual({ [col]: { sort: "asc", nulls: "last" } });
    },
  );
});
