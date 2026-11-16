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

export type StatusTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

// Presentation only. Early stages are quiet; momentum is accent/success; LOST is the only danger.
const LEAD_STATUS_TONES: Record<string, StatusTone> = {
  NEW: "neutral",
  QUALIFIED: "info",
  RESEARCHING: "info",
  OPPORTUNITY: "accent",
  OUTREACH: "accent",
  REPLIED: "success",
  QUALIFIED_CONVERSATION: "success",
  MEETING: "success",
  PROPOSAL: "success",
  NEGOTIATION: "warning",
  WON: "success",
  LOST: "danger",
};

/** Unknown statuses fall back to neutral rather than guessing a meaning. */
export function leadStatusTone(status: string): StatusTone {
  return LEAD_STATUS_TONES[status] ?? "neutral";
}
