export interface ActivityRow {
  id: string;
  type: string;
  message: string;
  createdAt: string;
  companyId: string | null;
  leadId: string | null;
  company: { id: string; name: string } | null;
}

export const ACTIVITY_TYPES = [
  "CAMPAIGN_CREATED",
  "LEAD_DISCOVERED",
  "LEAD_ADDED",
  "LEAD_IMPORTED",
  "LEAD_QUALIFIED",
  "STATUS_CHANGED",
  "RESEARCH_STARTED",
  "RESEARCH_COMPLETED",
  "RESEARCH_FAILED",
  "OPPORTUNITY_IDENTIFIED",
  "OUTREACH_DRAFTED",
  "OUTREACH_APPROVED",
  "OUTREACH_REJECTED",
  "OUTREACH_SENT",
  "OUTREACH_FAILED",
  "FOLLOWUP_SENT",
  "FOLLOWUP_FAILED",
  "FOLLOWUP_STOPPED",
  "REPLY_RECEIVED",
  "CONVERSATION_ESCALATED",
  "AI_RESPONSE_DRAFTED",
  "AI_RESPONSE_SENT",
  "MEETING_BOOKED",
  "NOTE",
  "CLIENT_REPORT_GENERATED",
  "CLIENT_REPORT_APPROVED",
  "CLIENT_REPORT_PUBLISHED",
  "CLIENT_REPORT_REVOKED",
  "DISCOVERY_JOB_COMPLETED",
  "DISCOVERY_JOB_FAILED",
  "WEBSITE_CONCEPT_GENERATED",
  "WEBSITE_CONCEPT_FAILED",
] as const;

export function activityTypeLabel(type: string) {
  return type.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
