import { PageShell } from "@/components/dashboard/page-shell";
import { N8nStatusPanel } from "./n8n-status-panel";

export default function N8nPage() {
  return (
    <PageShell
      title="n8n"
      description="Connection status and workflow mapping to the n8n instance."
    >
      <N8nStatusPanel />
    </PageShell>
  );
}
