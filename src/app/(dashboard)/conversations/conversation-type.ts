export interface MessageRow {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  subject: string | null;
  body: string;
  fromEmail: string | null;
  intent: string | null;
  sentiment: string | null;
  confidence: number | null;
  recommendedResponse: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface ConversationRow {
  id: string;
  status: "ACTIVE" | "ESCALATED" | "RESOLVED" | "UNSUBSCRIBED";
  escalationReason: string | null;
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
  messages: MessageRow[];
}
