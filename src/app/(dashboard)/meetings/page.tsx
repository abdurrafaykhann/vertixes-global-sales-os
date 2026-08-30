import { PageShell } from "@/components/dashboard/page-shell";
import { MeetingsPanel } from "./meetings-panel";

export default function MeetingsPage() {
  return (
    <PageShell
      title="Meetings"
      description="Real Cal.com bookings and manually logged meetings — never a fabricated sync."
    >
      <MeetingsPanel />
    </PageShell>
  );
}
