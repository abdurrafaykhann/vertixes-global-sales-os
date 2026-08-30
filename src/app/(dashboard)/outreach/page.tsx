import { PageShell } from "@/components/dashboard/page-shell";
import { OutreachTable } from "./outreach-table";

export default function OutreachPage() {
  return (
    <PageShell
      title="Outreach"
      description="Pending-approval queue for AI-drafted messages, plus sent history. Every draft cites a real fact from research and passes a banned-phrase filter before it can reach approval."
    >
      <OutreachTable />
    </PageShell>
  );
}
