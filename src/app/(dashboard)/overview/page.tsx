import { PageShell } from "@/components/dashboard/page-shell";
import { OverviewPanel } from "./overview-panel";

export default function OverviewPage() {
  return (
    <PageShell title="Overview" description="Pipeline health, funnel, and today's priorities.">
      <OverviewPanel />
    </PageShell>
  );
}
