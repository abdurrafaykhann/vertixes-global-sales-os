import { PageShell } from "@/components/dashboard/page-shell";
import { ResearchTable } from "./research-table";

export default function ResearchPage() {
  return (
    <PageShell
      title="Research"
      description="Business research reports, evidence, and confidence-scored problems across every researched lead."
    >
      <ResearchTable />
    </PageShell>
  );
}
