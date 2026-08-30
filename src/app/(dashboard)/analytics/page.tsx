import { PageShell } from "@/components/dashboard/page-shell";
import { AnalyticsPanel } from "./analytics-panel";

export default function AnalyticsPage() {
  return (
    <PageShell
      title="Analytics"
      description="Funnel, reply-rate, agent performance, and revenue analytics — computed live from real CRM data."
    >
      <AnalyticsPanel />
    </PageShell>
  );
}
