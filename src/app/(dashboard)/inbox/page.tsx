import Link from "next/link";
import { PageShell } from "@/components/dashboard/page-shell";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { db } from "@/server/db";
import { listAttributionTargets, listInbox, type InboxView } from "@/server/services/inbox/manage";
import { CheckNowButton, UnmatchedActions } from "./inbox-actions";

export const dynamic = "force-dynamic";

const TABS: { view: InboxView; label: string }[] = [
  { view: "all", label: "All mail" },
  { view: "unmatched", label: "Unmatched" },
  { view: "bounces", label: "Bounces" },
  { view: "auto", label: "Auto-replies" },
];

const KIND: Record<string, { label: string; tone: BadgeTone }> = {
  HUMAN: { label: "Reply", tone: "accent" },
  BOUNCE: { label: "Bounce", tone: "danger" },
  AUTO_REPLY: { label: "Auto-reply", tone: "neutral" },
};

const MATCHED_BY: Record<string, string> = {
  "in-reply-to": "matched by the email it replies to",
  references: "matched by the email thread",
  "bounced-message": "matched by the email that bounced",
  thread: "matched by an earlier message in the thread",
  sender: "matched by sender address (less certain)",
  manual: "attached by you",
};

function bounceLine(m: { bouncePermanent: boolean | null; bounceStatus: string | null; bounceRecipient: string | null }) {
  const who = m.bounceRecipient ?? "an address";
  if (m.bouncePermanent === true) return `Permanent failure for ${who}${m.bounceStatus ? ` (${m.bounceStatus})` : ""}. The address is on the do-not-contact list.`;
  if (m.bouncePermanent === false) return `Temporary problem delivering to ${who}${m.bounceStatus ? ` (${m.bounceStatus})` : ""}. Nothing was changed.`;
  return `A delivery problem was reported for ${who}, but it doesn't say whether it is permanent. Nothing was changed.`;
}

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view: raw } = await searchParams;
  const view = (TABS.find((t) => t.view === raw)?.view ?? "all") as InboxView;
  const [{ messages, counts }, targets, states] = await Promise.all([
    listInbox(view),
    view === "unmatched" ? listAttributionTargets() : Promise.resolve([]),
    db.mailAccountSyncState.findMany({ orderBy: { accountKey: "asc" } }),
  ]);
  const failing = states.filter((s) => s.lastError);
  const lastPolled = states.map((s) => s.lastPolledAt).filter((d): d is Date => Boolean(d)).sort((a, b) => b.getTime() - a.getTime())[0];

  return (
    <PageShell
      title="Inbox"
      description="Every message that arrives in your sending mailboxes: replies, bounces, auto-replies and anything we couldn't place. The app only reads your mailbox; it never marks, moves or deletes anything."
      actions={<CheckNowButton />}
    >
      {states.length === 0 && (
        <Card>
          <EmptyState title="No mailbox has been checked yet" description="Add an email account (or set IMAP_HOST, IMAP_USER and IMAP_PASSWORD) and the inbox is read every 15 minutes." />
        </Card>
      )}
      {failing.length > 0 && (
        <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
          {failing.map((s) => (
            <p key={s.id}>
              Couldn&apos;t read the {s.accountKey === "env" ? "main" : ""} mailbox{s.accountKey === "env" ? "" : ` (${s.accountKey})`}: {s.lastError}
            </p>
          ))}
        </div>
      )}
      {lastPolled && <p className="-mt-3 text-[13px] text-muted">Last checked {lastPolled.toLocaleString()}.</p>}

      <nav aria-label="Inbox views" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.view}
            href={t.view === "all" ? "/inbox" : `/inbox?view=${t.view}`}
            aria-current={t.view === view ? "page" : undefined}
            className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${t.view === view ? "border-border-strong bg-surface-raised font-medium" : "border-border text-muted hover:text-foreground"}`}
          >
            {t.label}
            <span className="tabular-nums text-xs text-muted">{counts[t.view]}</span>
          </Link>
        ))}
      </nav>

      {messages.length === 0 ? (
        <Card>
          <EmptyState title={view === "unmatched" ? "Nothing unmatched" : "No mail here yet"} description={view === "unmatched" ? "Every message so far has been placed on a lead." : "Mail appears here after the next inbox check."} />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {messages.map((m) => (
            <li key={m.id} className="rounded-lg border border-border bg-surface-raised p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={KIND[m.kind].tone}>{KIND[m.kind].label}</Badge>
                    {m.status === "UNMATCHED" && <Badge tone="warning">Unmatched</Badge>}
                    {m.status === "MATCHED" && !m.processed && m.kind !== "AUTO_REPLY" && <Badge tone="info">Waiting to be handled</Badge>}
                    <span className="truncate text-sm font-medium">{m.subject ?? "(no subject)"}</span>
                  </div>
                  <p className="mt-1 text-[13px] text-muted">
                    From {m.fromName ? `${m.fromName} ` : ""}
                    {m.fromEmail ? `<${m.fromEmail}>` : "(unknown sender)"} · <time dateTime={m.receivedAt.toISOString()}>{m.receivedAt.toLocaleString()}</time>
                  </p>
                </div>
                {m.companyName && (
                  <div className="text-right text-[13px]">
                    {m.leadId ? (
                      <Link href={`/leads/${m.leadId}`} className="font-medium text-accent hover:underline">
                        {m.companyName}
                      </Link>
                    ) : (
                      <span className="font-medium">{m.companyName}</span>
                    )}
                    {m.matchedBy && <p className="text-xs text-muted">{MATCHED_BY[m.matchedBy]}</p>}
                  </div>
                )}
              </div>
              {m.kind === "BOUNCE" ? <p className="mt-2 text-[13px]">{bounceLine(m)}</p> : m.snippet && <p className="mt-2 line-clamp-3 text-[13px] text-muted">{m.snippet}</p>}
              {m.status === "UNMATCHED" && (
                <div className="mt-3 border-t border-border pt-3">
                  <UnmatchedActions
                    mailId={m.id}
                    targets={targets.map((t) => ({ id: t.id, label: `${t.company.name} · ${t.subject}` }))}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
