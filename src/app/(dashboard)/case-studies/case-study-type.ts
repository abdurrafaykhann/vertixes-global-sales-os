export interface CaseStudyRow {
  id: string;
  title: string;
  clientName: string;
  industry: string;
  problem: string;
  solution: string;
  implementation: string | null;
  results: string;
  metrics: Record<string, string | number> | null;
  technologies: string[];
  approvedClaims: string[];
  mediaUrls: string[];
  createdAt: string;
  agents: { agent: { id: string; name: string } }[];
}
