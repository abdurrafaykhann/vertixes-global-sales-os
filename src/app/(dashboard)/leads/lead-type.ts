export interface LeadRow {
  id: string;
  status: string;
  leadScore: number | null;
  websiteScore: number | null;
  aiOpportunityScore: number | null;
  websiteOpportunityTier: "NONE" | "LOW" | "MEDIUM" | "HIGH";
  researchStatus: string;
  sourceType: "N8N" | "CSV" | "MANUAL";
  createdAt: string;
  campaign: { id: string; name: string } | null;
  owner?: { id: string; name: string } | null;
  company: {
    id: string;
    name: string;
    domain: string | null;
    website: string | null;
    industry: string | null;
    location: string | null;
    isDemo: boolean;
    contacts: {
      id: string;
      name: string;
      jobTitle: string | null;
      email: string | null;
      phone: string | null;
      linkedinUrl: string | null;
      facebookUrl: string | null;
      instagramUrl: string | null;
      seniority: "DECISION_MAKER" | "TEAM_MEMBER" | "UNKNOWN";
    }[];
  };
}
