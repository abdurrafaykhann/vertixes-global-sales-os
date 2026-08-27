export const LEAD_STATUS_LABELS: Record<string, string> = {
  NEW: "New Lead",
  QUALIFIED: "Qualified",
  RESEARCHING: "Researching",
  OPPORTUNITY: "Opportunity",
  OUTREACH: "Outreach",
  REPLIED: "Replied",
  QUALIFIED_CONVERSATION: "Qualified Conversation",
  MEETING: "Meeting",
  PROPOSAL: "Proposal",
  NEGOTIATION: "Negotiation",
  WON: "Won",
  LOST: "Lost",
};

export const LEAD_STATUS_ORDER = Object.keys(LEAD_STATUS_LABELS);

export function leadStatusLabel(status: string) {
  return LEAD_STATUS_LABELS[status] ?? status;
}
