export interface OutreachRow {
  id: string;
  status: "DRAFTING" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "SENT" | "FAILED";
  subject: string;
  body: string;
  citedFacts: string[];
  rejectionReason: string | null;
  failedReason: string | null;
  sentAt: string | null;
  createdAt: string;
  leadId: string;
  company: {
    name: string;
    industry: string | null;
    location: string | null;
  };
  contact: {
    name: string;
    email: string | null;
  } | null;
  followUps: {
    id: string;
    sequenceStep: number;
    dayOffset: number;
    status: string;
    scheduledFor: string;
  }[];
}
