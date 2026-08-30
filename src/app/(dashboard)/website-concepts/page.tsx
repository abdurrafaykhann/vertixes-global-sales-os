import { PageShell } from "@/components/dashboard/page-shell";
import { WebsiteConceptsTable } from "./website-concepts-table";

export default function WebsiteConceptsPage() {
  return (
    <PageShell
      title="Website Concepts"
      description="Generated redesign/new-site concepts with private preview links, grounded in each lead's real research."
    >
      <WebsiteConceptsTable />
    </PageShell>
  );
}
