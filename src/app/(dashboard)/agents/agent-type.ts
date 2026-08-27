export interface AgentRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  category: string;
  capabilities: string[];
  problemsSolved: string[];
  industries: string[];
  integrations: string[];
  inputRequirements: string | null;
  output: string | null;
  deploymentRequirements: string | null;
  estImplementationDays: number | null;
  setupPrice: number | null;
  monthlyPrice: number | null;
  status: "ACTIVE" | "DRAFT" | "ARCHIVED";
  demoUrl: string | null;
  documentationUrl: string | null;
  n8nWorkflowId: string | null;
  tags: string[];
  createdAt: string;
  caseStudies: { caseStudy: { id: string; title: string; clientName: string } }[];
}
