import { PageShell } from "@/components/dashboard/page-shell";
import { PipelineBoard } from "./pipeline-board";

export default function PipelinePage() {
  return (
    <PageShell
      title="Pipeline"
      description="Kanban-style view of the CRM pipeline, New Lead through Won/Lost — drag a card to change its status."
    >
      <PipelineBoard />
    </PageShell>
  );
}
