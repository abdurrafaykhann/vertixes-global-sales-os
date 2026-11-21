"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi } from "./api-client";

type Status = "DRAFT" | "ACTIVE" | "PAUSED" | "COMPLETED";

function Problems({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null;
  return (
    <ul role="alert" className="flex flex-col gap-1 text-[13px] text-danger">
      {problems.map((p) => (
        <li key={p}>{p}</li>
      ))}
    </ul>
  );
}

/** Launch / pause / resume / end. Every refusal comes back as a plain list of what to fix. */
export function CampaignControls({ campaignId, status }: { campaignId: string; status: Status }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);

  async function run(action: "launch" | "pause" | "resume" | "complete", confirm?: string) {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(action);
    setProblems([]);
    const res = await callApi(`/api/outreach/campaigns/${campaignId}/${action}`, "POST", {});
    setBusy(null);
    if (!res.ok) setProblems(res.problems);
    else router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {status === "DRAFT" && (
          <Button variant="primary" onClick={() => run("launch", "Launch this campaign? It will start drafting first emails into your review queue. Nothing is sent until you approve each one.")} disabled={busy !== null}>
            {busy === "launch" ? "Launching…" : "Launch"}
          </Button>
        )}
        {status === "ACTIVE" && (
          <Button onClick={() => run("pause")} disabled={busy !== null}>
            {busy === "pause" ? "Pausing…" : "Pause"}
          </Button>
        )}
        {status === "PAUSED" && (
          <Button variant="primary" onClick={() => run("resume")} disabled={busy !== null}>
            {busy === "resume" ? "Resuming…" : "Resume"}
          </Button>
        )}
        {status !== "COMPLETED" && status !== "DRAFT" && (
          <Button variant="danger" onClick={() => run("complete", "End this campaign for good? Every follow-up still scheduled will be stopped. This can't be undone.")} disabled={busy !== null}>
            End campaign
          </Button>
        )}
      </div>
      <Problems problems={problems} />
    </div>
  );
}

export function ApproveTemplateButton({ campaignId, stepIndex }: { campaignId: string; stepIndex: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  async function approve() {
    setBusy(true);
    setProblems([]);
    const res = await callApi(`/api/outreach/campaigns/${campaignId}/templates/${stepIndex}/approve`, "POST", {});
    setBusy(false);
    if (!res.ok) setProblems(res.problems);
    else router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" onClick={approve} disabled={busy}>
        {busy ? "Approving…" : "Approve this wording"}
      </Button>
      <Problems problems={problems} />
    </div>
  );
}
