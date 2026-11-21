import { PageShell } from "@/components/dashboard/page-shell";
import { ConversationsTable } from "./conversations-table";
import { ReplyQualityPanel } from "./reply-quality-panel";

export const dynamic = "force-dynamic";

export default function ConversationsPage() {
  return (
    <PageShell
      title="Conversations"
      description="Inbox with intent/sentiment classification and AI-recommended replies. Pricing questions, legal-topic replies, and low-confidence classifications are escalated rather than auto-sent. A request to stop is always honoured."
    >
      <ConversationsTable />
      <ReplyQualityPanel />
    </PageShell>
  );
}
