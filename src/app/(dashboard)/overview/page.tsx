import { PageShell } from "@/components/dashboard/page-shell";
import { OverviewPanel } from "./overview-panel";
import { CommandCenterPanel } from "./command-center-panel";

export default function OverviewPage() {
  return (
    <PageShell title="Overview" description="Pipeline health, funnel, and today's priorities.">
      <div className="flex flex-col gap-6">
        <OverviewPanel />
        <CommandCenterPanel />
      </div>
    </PageShell>
  );
}
