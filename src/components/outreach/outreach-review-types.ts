export interface OutreachStrategyData {
  signal: string;
  evidenceStatement: string;
  evidenceSourceUrl: string | null;
  opportunitySummary: string;
  vertixesSolution: string;
  additionalCapabilities: string[];
  decisionMakerRelevance: "HIGH" | "MEDIUM" | "LOW";
  outreachAngle: string;
  cta: string;
  confidence: number;
}

export interface OutreachVariantData {
  id: string;
  angle: "OPPORTUNITY" | "PROBLEM" | "INSIGHT";
  framework: "OBSERVATION" | "QUESTION" | "AI_RETROFIT" | "WEBSITE_DIGITAL" | "HIRING_SIGNAL";
  subject: string;
  body: string;
  score: number;
  scoreReasoning: string;
  selected: boolean;
}

export interface OutreachQualityCheckData {
  passed: boolean;
  dimensions: Record<string, { ok: boolean; note: string }>;
  reasons: string[];
}

export interface OutreachReviewData {
  subject: string;
  body: string;
  angle: "OPPORTUNITY" | "PROBLEM" | "INSIGHT" | null;
  framework: string | null;
  subjectCandidates: string[] | null;
  contact: { name: string; email: string | null; jobTitle?: string | null } | null;
  strategy: OutreachStrategyData | null;
  variants: OutreachVariantData[];
  qualityCheck: OutreachQualityCheckData | null;
}
