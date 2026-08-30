import { PageShell } from "@/components/dashboard/page-shell";
import { FollowUpsTable } from "./followups-table";

export default function FollowUpsPage() {
  return (
    <PageShell
      title="Follow-ups"
      description="Scheduled follow-up sequences per opportunity (Day 3/7/14 by default, configurable in Settings). Stops automatically once a lead has replied/progressed, or can be stopped manually."
    >
      <FollowUpsTable />
    </PageShell>
  );
}
