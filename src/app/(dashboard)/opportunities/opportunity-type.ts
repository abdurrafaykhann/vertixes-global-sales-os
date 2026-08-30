export interface OpportunityRow {
  id: string;
  leadId: string | null;
  totalScore: number;
  tier: "LOW" | "MEDIUM" | "HIGH" | "VERY_HIGH";
  businessFitScore: number;
  problemSeverityScore: number;
  solutionFitScore: number;
  budgetPotentialScore: number;
  evidenceConfidenceScore: number;
  contactabilityScore: number;
  updatedAt: string;
  company: {
    name: string;
    industry: string | null;
    location: string | null;
  };
  primarySolutionMatch: {
    reasoning: string;
    matchScore: number;
    agent: { name: string };
  } | null;
  researchReport: {
    problems: { statement: string }[];
    salesIntelligence: { salesAngle: string; recommendedCta: string } | null;
  };
}
