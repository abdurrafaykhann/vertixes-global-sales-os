export interface WorkflowRunRow {
  id: string;
  workflowType: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  currentStage: string | null;
  progress: number;
  errorMessage: string | null;
  retryCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface EvidenceRow {
  id: string;
  statement: string;
  sourceUrl: string | null;
  sourceType: string;
  confidence: number;
  capturedAt: string;
}

export interface ProblemRow {
  id: string;
  statement: string;
  whyItMatters: string | null;
  potentialImpact: string | null;
  confidence: number;
  confidenceTier: "CONFIRMED_OBSERVATION" | "STRONG_INFERENCE" | "WEAK_INFERENCE";
  evidence: { evidence: EvidenceRow }[];
}

export interface WebsiteAuditRow {
  id: string;
  overallScore: number | null;
  designScore: number | null;
  uxScore: number | null;
  mobileScore: number | null;
  performanceScore: number | null;
  conversionScore: number | null;
  contentScore: number | null;
  trustScore: number | null;
  technicalScore: number | null;
  topProblems: string[] | null;
  recommendedImprovements: string[] | null;
  reasoning: string | null;
  methodologyNote: string | null;
}

export interface SolutionMatchRow {
  id: string;
  matchScore: number;
  reasoning: string;
  rank: number;
  agent: {
    id: string;
    name: string;
    category: string;
    description: string;
    capabilities: string[];
    demoUrl: string | null;
  };
  problem: { id: string; statement: string } | null;
}

export interface SalesIntelligenceRow {
  id: string;
  opportunityScore: number;
  salesAngle: string;
  recommendedCta: string;
  likelyObjections: { objection: string; response: string }[];
  talkingPoints: string[];
  internalNotes: string | null;
  primaryProblem: { id: string; statement: string } | null;
  secondaryProblem: { id: string; statement: string } | null;
}

export interface ResearchReportRow {
  id: string;
  summary: string | null;
  businessModel: string | null;
  services: string | null;
  targetCustomers: string | null;
  industryNotes: string | null;
  observedProcesses: string[] | null;
  technology: string[] | null;
  customerExperience: string | null;
  automationOpportunities: string[] | null;
  unknowns: string[];
  researchConfidence: number | null;
  createdAt: string;
  websiteAudit: WebsiteAuditRow | null;
  evidence: EvidenceRow[];
  problems: ProblemRow[];
  solutionMatches: SolutionMatchRow[];
  salesIntelligence: SalesIntelligenceRow | null;
}
