export interface ResearchReportListRow {
  id: string;
  summary: string | null;
  researchConfidence: number | null;
  createdAt: string;
  company: {
    name: string;
    industry: string | null;
    location: string | null;
    leads: { id: string }[];
  };
  problems: { id: string }[];
  websiteAudit: { overallScore: number | null } | null;
}
