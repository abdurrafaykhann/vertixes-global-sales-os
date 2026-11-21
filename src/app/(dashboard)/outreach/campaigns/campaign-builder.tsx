"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { callApi } from "./api-client";
import type { BuilderStep, BuilderValues } from "./builder-defaults";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const field = "flex flex-col gap-1 text-[13px] text-muted";

/** Create or edit a campaign. Validation lives on the server; this just shows what it says. */
export function CampaignBuilder({
  campaignId,
  initial,
  discoveryCampaigns,
}: {
  campaignId?: string;
  initial: BuilderValues;
  discoveryCampaigns: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [v, setV] = useState<BuilderValues>(initial);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  const set = <K extends keyof BuilderValues>(k: K, val: BuilderValues[K]) => setV((p) => ({ ...p, [k]: val }));
  const setStep = (i: number, patch: Partial<BuilderStep>) => setV((p) => ({ ...p, steps: p.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  function addStep() {
    setV((p) => {
      const last = p.steps[p.steps.length - 1];
      return { ...p, steps: [...p.steps, { stepIndex: p.steps.length, dayOffset: (last?.dayOffset ?? 0) + 4, approvalMode: "REVIEW_EACH", subjectTemplate: "", bodyTemplate: "" }] };
    });
  }
  const removeStep = (i: number) => setV((p) => ({ ...p, steps: p.steps.filter((_, j) => j !== i).map((s, j) => ({ ...s, stepIndex: j })) }));

  async function save() {
    setBusy(true);
    setProblems([]);
    const payload = {
      name: v.name,
      audience: {
        ...(v.minLeadScore.trim() ? { minLeadScore: Number(v.minLeadScore) } : {}),
        ...(v.leadCampaignId ? { leadCampaignId: v.leadCampaignId } : {}),
      },
      timezone: v.timezone.trim(),
      sendDays: v.sendDays,
      windowStartHour: v.windowStartHour,
      windowEndHour: v.windowEndHour,
      dailyCap: v.dailyCap,
      steps: v.steps.map((s) => ({
        stepIndex: s.stepIndex,
        dayOffset: s.dayOffset,
        approvalMode: s.approvalMode,
        ...(s.approvalMode === "PRE_APPROVED_TEMPLATE" ? { subjectTemplate: s.subjectTemplate, bodyTemplate: s.bodyTemplate } : {}),
      })),
    };
    const res = campaignId
      ? await callApi(`/api/outreach/campaigns/${campaignId}`, "PATCH", payload)
      : await callApi<{ campaign: { id: string } }>("/api/outreach/campaigns", "POST", payload);
    setBusy(false);
    if (!res.ok) return setProblems(res.problems);
    if (campaignId) router.refresh();
    else router.push(`/outreach/campaigns/${(res.data as { campaign: { id: string } }).campaign.id}`);
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Card>
        <CardHeader title="Basics" />
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
          <label className={`${field} sm:col-span-2`}>
            Campaign name
            <Input value={v.name} onChange={(e) => set("name", e.target.value)} required maxLength={120} />
          </label>
          <label className={field}>
            Only leads from this discovery campaign (optional)
            <Select value={v.leadCampaignId} onChange={(e) => set("leadCampaignId", e.target.value)}>
              <option value="">Any</option>
              {discoveryCampaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </label>
          <label className={field}>
            Minimum lead score (optional)
            <Input type="number" min={0} max={100} value={v.minLeadScore} onChange={(e) => set("minLeadScore", e.target.value)} placeholder="0-100" />
          </label>
          <p className="text-xs text-muted sm:col-span-2">
            Only leads that haven&apos;t been emailed, have a deliverable email and a researched opportunity are included, and no one who is suppressed or unsubscribed. The audience preview on the next screen shows who and why not.
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader title="When it may send" description="Times are in the time zone below. Nothing goes outside these days and hours." />
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
          <label className={field}>
            Time zone
            <Input value={v.timezone} onChange={(e) => set("timezone", e.target.value)} placeholder="e.g. Europe/London" required />
          </label>
          <label className={field}>
            Daily send cap (first emails + follow-ups)
            <Input type="number" min={1} max={500} value={v.dailyCap} onChange={(e) => set("dailyCap", Number(e.target.value))} />
          </label>
          <fieldset className="sm:col-span-2">
            <legend className="mb-1 text-[13px] text-muted">Days</legend>
            <div className="flex flex-wrap gap-3">
              {DAYS.map((d, i) => (
                <label key={d} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={v.sendDays.includes(i)}
                    onChange={(e) => set("sendDays", e.target.checked ? [...v.sendDays, i].sort() : v.sendDays.filter((x) => x !== i))}
                  />
                  {d}
                </label>
              ))}
            </div>
          </fieldset>
          <label className={field}>
            Opens at
            <Select value={v.windowStartHour} onChange={(e) => set("windowStartHour", Number(e.target.value))}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>{`${String(h).padStart(2, "0")}:00`}</option>
              ))}
            </Select>
          </label>
          <label className={field}>
            Closes at
            <Select value={v.windowEndHour} onChange={(e) => set("windowEndHour", Number(e.target.value))}>
              {Array.from({ length: 24 }, (_, h) => h + 1).map((h) => (
                <option key={h} value={h}>{`${String(h).padStart(2, "0")}:00`}</option>
              ))}
            </Select>
          </label>
        </div>
      </Card>

      <Card>
        <CardHeader title="Sequence" description="Step 0 is the first email: written per company and always reviewed by you. Later steps are follow-ups." />
        <ol className="divide-y divide-border">
          {v.steps.map((s, i) => (
            <li key={i} className="flex flex-col gap-3 px-5 py-4">
              <div className="flex flex-wrap items-end gap-3">
                <span className="pb-2 text-sm font-medium">{i === 0 ? "First email" : `Follow-up ${i}`}</span>
                <label className={field}>
                  Day
                  <Input type="number" min={0} max={90} className="w-20" value={s.dayOffset} disabled={i === 0} onChange={(e) => setStep(i, { dayOffset: Number(e.target.value) })} />
                </label>
                {i > 0 && (
                  <label className={field}>
                    Approval
                    <Select value={s.approvalMode} onChange={(e) => setStep(i, { approvalMode: e.target.value as BuilderStep["approvalMode"] })}>
                      <option value="REVIEW_EACH">Review each message</option>
                      <option value="PRE_APPROVED_TEMPLATE">Pre-approved wording</option>
                    </Select>
                  </label>
                )}
                {i > 0 && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => removeStep(i)} aria-label={`Remove follow-up ${i}`}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                )}
              </div>
              {i === 0 && <p className="text-xs text-muted">Drafted by the outreach strategist from each company&apos;s research, then queued for your approval.</p>}
              {i > 0 && s.approvalMode === "REVIEW_EACH" && (
                <p className="text-xs text-muted">An AI draft is written for each person about a day ahead and waits in your review queue. It only sends after you approve that exact text.</p>
              )}
              {s.approvalMode === "PRE_APPROVED_TEMPLATE" && (
                <div className="grid gap-3">
                  <label className={field}>
                    Subject
                    <Input value={s.subjectTemplate} onChange={(e) => setStep(i, { subjectTemplate: e.target.value })} placeholder="Quick follow-up for {{companyName}}" />
                  </label>
                  <label className={field}>
                    Message
                    <textarea
                      value={s.bodyTemplate}
                      onChange={(e) => setStep(i, { bodyTemplate: e.target.value })}
                      rows={5}
                      placeholder="Hi {{firstName}}, …"
                      className="rounded-md border border-border-strong bg-surface-raised px-3 py-2 text-sm text-foreground"
                    />
                  </label>
                  <p className="text-xs text-muted">
                    Only <code className="font-mono">{"{{firstName}}"}</code> and <code className="font-mono">{"{{companyName}}"}</code> can be filled in, from real data. If a first name isn&apos;t known the message is skipped, never guessed. You approve this exact wording once before launch; changing it later cancels that approval.
                  </p>
                </div>
              )}
            </li>
          ))}
        </ol>
        <div className="border-t border-border px-5 py-3">
          <Button type="button" size="sm" onClick={addStep} disabled={v.steps.length >= 6}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Add follow-up
          </Button>
        </div>
      </Card>

      {problems.length > 0 && (
        <ul role="alert" className="flex flex-col gap-1 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <div className="flex gap-3">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : campaignId ? "Save changes" : "Create campaign"}
        </Button>
      </div>
    </form>
  );
}
