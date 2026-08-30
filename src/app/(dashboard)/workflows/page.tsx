import { PageShell } from "@/components/dashboard/page-shell";
import { WorkflowsTable } from "./workflows-table";

export default function WorkflowsPage() {
  return (
    <PageShell
      title="Workflows"
      description="Live status of every automated pipeline step (queued/running/completed/failed), whether run in-process or by n8n."
    >
      <WorkflowsTable />
    </PageShell>
  );
}
