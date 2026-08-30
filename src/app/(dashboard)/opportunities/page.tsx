import { PageShell } from "@/components/dashboard/page-shell";
import { OpportunitiesTable } from "./opportunities-table";

export default function OpportunitiesPage() {
  return (
    <PageShell
      title="Opportunities"
      description="Scored, tiered opportunities with matched solutions and sales strategy — a deterministic weighted score computed from research already on file, never a second AI opinion."
    >
      <OpportunitiesTable />
    </PageShell>
  );
}
