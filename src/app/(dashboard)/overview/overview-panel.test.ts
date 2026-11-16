import { describe, expect, it } from "vitest";
import { attentionItems, type Snapshot } from "./overview-panel";

const base: Snapshot = {
  totalLeads: 0,
  newOpportunities: 0,
  pendingOutreachApprovals: 0,
  escalatedConversations: 0,
  followUpsDueToday: 0,
  meetingsToday: 0,
  recentReplies: 0,
  activePipelineCount: 0,
  topOpportunity: null,
};

describe("attentionItems", () => {
  it("is empty when nothing needs a person", () => {
    expect(attentionItems(base)).toEqual([]);
  });

  it("orders by urgency: escalations, approvals, follow-ups, meetings", () => {
    const keys = attentionItems({
      ...base,
      meetingsToday: 1,
      followUpsDueToday: 5,
      pendingOutreachApprovals: 7,
      escalatedConversations: 2,
    }).map((i) => i.key);
    expect(keys).toEqual(["escalated", "approvals", "followups", "meetings"]);
  });

  it("omits zero-count categories", () => {
    const keys = attentionItems({ ...base, pendingOutreachApprovals: 3 }).map((i) => i.key);
    expect(keys).toEqual(["approvals"]);
  });

  it("pluralises correctly, including the singular case", () => {
    const one = attentionItems({ ...base, escalatedConversations: 1, pendingOutreachApprovals: 1 });
    expect(one[0].text).toBe("1 conversation escalated for human review");
    expect(one[1].text).toBe("1 outreach draft waiting for your approval");
    const many = attentionItems({ ...base, escalatedConversations: 2, pendingOutreachApprovals: 7 });
    expect(many[0].text).toBe("2 conversations escalated for human review");
    expect(many[1].text).toBe("7 outreach drafts waiting for your approval");
  });

  it("links each item to the screen where it is resolved", () => {
    const hrefs = Object.fromEntries(
      attentionItems({ ...base, escalatedConversations: 1, pendingOutreachApprovals: 1, followUpsDueToday: 1, meetingsToday: 1 }).map(
        (i) => [i.key, i.href],
      ),
    );
    expect(hrefs).toEqual({
      escalated: "/conversations",
      approvals: "/outreach",
      followups: "/followups",
      meetings: "/meetings",
    });
  });

  it("escalations are danger, approvals warning (severity carries meaning)", () => {
    const items = attentionItems({ ...base, escalatedConversations: 1, pendingOutreachApprovals: 1 });
    expect(items[0].tone).toBe("danger");
    expect(items[1].tone).toBe("warning");
  });
});
