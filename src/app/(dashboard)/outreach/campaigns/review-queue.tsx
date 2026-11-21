"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { callApi } from "./api-client";

export interface ReviewItem {
  id: string;
  companyName: string;
  to: string | null;
  step: number;
  subject: string;
  body: string;
  scheduledFor: string;
}

function ReviewCard({ item }: { item: ReviewItem }) {
  const router = useRouter();
  const [subject, setSubject] = useState(item.subject);
  const [body, setBody] = useState(item.body);
  const [busy, setBusy] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const dirty = subject !== item.subject || body !== item.body;

  async function act(action: "approve" | "reject" | "edit") {
    setBusy(action);
    setProblems([]);
    const payload = action === "edit" ? { action, subject, body } : action === "reject" ? { action, reason: window.prompt("Why reject this follow-up? (optional)") ?? "" } : { action };
    const res = await callApi(`/api/followups/${item.id}/review`, "POST", payload);
    setBusy(null);
    if (!res.ok) setProblems(res.problems);
    else router.refresh();
  }

  return (
    <li className="flex flex-col gap-3 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{item.companyName}</span>
        <span className="text-[13px] text-muted">
          Step {item.step} · to {item.to ?? "no email on file"} · goes out {new Date(item.scheduledFor).toLocaleString()} if approved
        </span>
      </div>
      <label className="flex flex-col gap-1 text-[13px] text-muted">
        Subject
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-[13px] text-muted">
        Message
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={6}
          className="rounded-md border border-border-strong bg-surface-raised px-3 py-2 text-sm text-foreground"
        />
      </label>
      <p className="text-xs text-muted">The sender identity, postal address and unsubscribe link are added automatically when it is sent.</p>
      {problems.length > 0 && (
        <ul role="alert" className="text-[13px] text-danger">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {dirty ? (
          <Button variant="primary" onClick={() => act("edit")} disabled={busy !== null}>
            {busy === "edit" ? "Saving…" : "Save changes"}
          </Button>
        ) : (
          <Button variant="primary" onClick={() => act("approve")} disabled={busy !== null}>
            {busy === "approve" ? "Approving…" : "Approve"}
          </Button>
        )}
        <Button variant="danger" onClick={() => act("reject")} disabled={busy !== null}>
          Reject
        </Button>
        {dirty && <span className="self-center text-xs text-muted">Save your edit first, then approve the new wording.</span>}
      </div>
    </li>
  );
}

/** Follow-ups waiting for a person. Approving does not send; it sends when due, inside the window and cap. */
export function ReviewQueue({ items }: { items: ReviewItem[] }) {
  return (
    <ul className="divide-y divide-border">
      {items.map((i) => (
        <ReviewCard key={i.id} item={i} />
      ))}
    </ul>
  );
}
