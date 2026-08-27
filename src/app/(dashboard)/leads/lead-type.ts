export interface LeadRow {
  id: string;
  status: string;
  leadScore: number | null;
  websiteScore: number | null;
  aiOpportunityScore: number | null;
  researchStatus: string;
  sourceType: "N8N" | "CSV" | "MANUAL";
  createdAt: string;
  campaign: { id: string; name: string } | null;
  company: {
    id: string;
    name: string;
    domain: string | null;
    industry: string | null;
    location: string | null;
    isDemo: boolean;
    contacts: { id: string; name: string; email: string | null }[];
  };
}
