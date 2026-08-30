import { PageShell } from "@/components/dashboard/page-shell";
import { ActivityFeed } from "./activity-feed";

export default function ActivityPage() {
  return (
    <PageShell
      title="Activity"
      description="Global feed of everything the system and its agents have done."
    >
      <ActivityFeed />
    </PageShell>
  );
}
