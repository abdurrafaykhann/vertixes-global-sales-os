import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { startSmtpSink } from "@/test/smtp-sink";
import { db } from "@/server/db";
import { SmtpProvider } from "@/server/providers/smtp-provider";
import { approveAndSendOutreach } from "../outreach";
import { defaultRunnerDeps, runCampaignTick, type RunnerDeps } from "./runner";
import { approveStepTemplate, createOutreachCampaign, launchOutreachCampaign } from "./service";
import { approveFollowUp } from "./review";
import { normalizeMessageId } from "../inbox/threading";

/**
 * The whole path, end to end, over real SMTP to a sandbox server:
 *   build campaign -> launch -> first email drafted -> a person approves it (the REAL approval path)
 *   -> it is delivered -> follow-ups are scheduled from the campaign's sequence -> a pre-approved template
 *   step and a reviewed step each go out only under their own rules -> everything carries the compliance
 *   footer and one-click unsubscribe headers.
 * The only fakes are the AI draft writers (no model calls in tests) and the clock for the follow-up days.
 */
const DAY = 24 * 60 * 60 * 1000;

describeDb("outreach campaign, end to end over SMTP", () => {
  let sink: Awaited<ReturnType<typeof startSmtpSink>>;
  const saved: Record<string, string | undefined> = {};

  beforeAll(async () => {
    sink = await startSmtpSink();
    for (const k of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "COMPLIANCE_SENDER_NAME", "COMPLIANCE_POSTAL_ADDRESS", "APP_URL", "AUTH_SECRET"]) saved[k] = process.env[k];
    Object.assign(process.env, {
      SMTP_HOST: "127.0.0.1", SMTP_PORT: String(sink.port), SMTP_USER: "sandbox", SMTP_PASSWORD: "sandbox", SMTP_FROM: "sales@vertixes.example",
      COMPLIANCE_SENDER_NAME: "Vertixes Global", COMPLIANCE_POSTAL_ADDRESS: "25 Wharton Street\nHamington 68000\nEngland",
      APP_URL: "https://app.example.test", AUTH_SECRET: "test-secret-test-secret-test-secret",
    });
  });
  afterAll(async () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await sink.close();
    await db.$disconnect();
  });
  beforeEach(async () => {
    await resetDb();
    sink.mails.length = 0;
  });

  it("delivers the first email and each follow-up only under its own approval rule", async () => {
    // A person (the reviewer) and a researched lead with a deliverable email.
    const user = await db.user.create({ data: { email: "reviewer@example.test", name: "Reviewer", passwordHash: "x" } });
    const company = await db.company.create({ data: { name: "Ely Dental", domain: "ely-dental.example", industry: "dentist" } });
    const contact = await db.contact.create({ data: { companyId: company.id, name: "Dr Jo Bloggs", email: "jo@ely-dental.example", emailMxStatus: "MX_FOUND" } });
    const lead = await db.lead.create({ data: { companyId: company.id, status: "OPPORTUNITY", leadScore: 80 } });
    const report = await db.researchReport.create({ data: { companyId: company.id, unknowns: [] } });
    const opportunity = await db.opportunity.create({
      data: {
        companyId: company.id, leadId: lead.id, researchReportId: report.id, businessFitScore: 1, problemSeverityScore: 1, solutionFitScore: 1,
        budgetPotentialScore: 1, evidenceConfidenceScore: 1, contactabilityScore: 1, totalScore: 60, tier: "HIGH", weightsSnapshot: {},
      },
    });

    // 1. Build and launch. Open every day, all day, so the real clock can't make this test flaky.
    const campaign = await createOutreachCampaign(
      {
        name: "Ely dentists",
        audience: {},
        timezone: "UTC",
        sendDays: [0, 1, 2, 3, 4, 5, 6],
        windowStartHour: 0,
        windowEndHour: 24,
        dailyCap: 10,
        steps: [
          { stepIndex: 0, dayOffset: 0, approvalMode: "REVIEW_EACH" },
          { stepIndex: 1, dayOffset: 3, approvalMode: "PRE_APPROVED_TEMPLATE", subjectTemplate: "A quick follow-up for {{companyName}}", bodyTemplate: "Hi {{firstName}}, just checking you saw my earlier note." },
          { stepIndex: 2, dayOffset: 7, approvalMode: "REVIEW_EACH" },
        ],
      },
      user.id,
    );
    await approveStepTemplate(campaign.id, 1, user.id);
    await launchOutreachCampaign(campaign.id, user.id);

    const t0 = new Date();
    const deps = (now: Date): RunnerDeps => ({
      ...defaultRunnerDeps,
      now: () => now,
      generateFirstDraft: async (opportunityId) =>
        db.outreach.create({
          data: {
            opportunityId, leadId: lead.id, companyId: company.id, contactId: contact.id, status: "PENDING_APPROVAL",
            subject: "Appointment reminders for Ely Dental",
            body: "Hello Dr Bloggs, I noticed Ely Dental offers online booking but sends no reminders. We build simple automations that cut missed appointments.",
            citedFacts: ["Ely Dental offers online booking"],
          },
        }),
      generateFollowUpDraft: async () => ({ subject: "One more thought on reminders", body: "A short idea on cutting missed appointments at Ely Dental.", citedCount: 1 }),
      // pickProvider is the real one: it resolves to the SMTP sandbox through SMTP_* env.
    });

    // 2. The tick drafts the first email into the review queue. It is NOT sent.
    await runCampaignTick(deps(t0));
    const first = await db.outreach.findUniqueOrThrow({ where: { opportunityId: opportunity.id } });
    expect(first).toMatchObject({ status: "PENDING_APPROVAL", campaignId: campaign.id });
    expect(sink.mails).toHaveLength(0);

    // 3. A person approves it through the real approval path: it is delivered over SMTP.
    await approveAndSendOutreach(first.id, user.id);
    expect(sink.mails).toHaveLength(1);
    const m1 = sink.mails[0];
    expect(m1.to).toEqual(["jo@ely-dental.example"]);
    expect(m1.headers.subject).toBe("Appointment reminders for Ely Dental");
    expect(m1.body).toContain("Hello Dr Bloggs");
    expect(m1.body).toContain("Vertixes Global");
    expect(m1.body).toContain("25 Wharton Street");
    expect(m1.body).toMatch(/https:\/\/app\.example\.test\/.*unsubscribe/i);
    expect(m1.headers["list-unsubscribe"]).toContain("https://app.example.test/");
    expect(m1.headers["list-unsubscribe-post"]).toBe("List-Unsubscribe=One-Click");

    const sent = await db.outreach.findUniqueOrThrow({ where: { id: first.id } });
    expect(sent).toMatchObject({ status: "SENT", approvedById: user.id });
    // The Message-ID we store is the one that really went over the wire: replies are threaded by it.
    expect(sent.sentMessageId).toBeTruthy();
    expect(sent.sentMessageId).toBe(normalizeMessageId(m1.headers["message-id"]));
    // Campaign mail follows the campaign's sequence, not the global Day 3/7/14 schedule.
    expect(await db.followUp.count({ where: { campaignId: null } })).toBe(0);

    // 4. The campaign schedules ITS follow-ups (days 3 and 7). Nothing is due yet.
    const t1 = await runCampaignTick(deps(new Date(t0.getTime() + 1000)));
    expect(t1.followUpsScheduled).toBe(2);
    expect(sink.mails).toHaveLength(1);

    // 5. Day 4: the pre-approved template step goes out, with real values filled in. The reviewed step is
    //    drafted into the queue and waits.
    const t2 = await runCampaignTick(deps(new Date(t0.getTime() + 4 * DAY)));
    expect(t2).toMatchObject({ followUpsSent: 1, followUpsDrafted: 0 });
    expect(sink.mails).toHaveLength(2);
    const m2 = sink.mails[1];
    expect(m2.headers.subject).toBe("A quick follow-up for Ely Dental");
    expect(m2.body).toContain("Hi Jo,"); // the title is skipped: "Dr Jo Bloggs" -> Jo
    expect(m2.body).toContain("25 Wharton Street");
    const sentFollowUp = await db.followUp.findFirstOrThrow({ where: { campaignId: campaign.id, sequenceStep: 1 } });
    expect(sentFollowUp.sentMessageId).toBe(normalizeMessageId(m2.headers["message-id"]));

    // 6. Day 6: the reviewed step is drafted ahead of time (within 24h of its due date). Still not sent.
    await runCampaignTick(deps(new Date(t0.getTime() + 6.5 * DAY)));
    const review = await db.followUp.findFirstOrThrow({ where: { campaignId: campaign.id, sequenceStep: 2 } });
    expect(review).toMatchObject({ reviewStatus: "PENDING_REVIEW", status: "SCHEDULED" });
    expect(sink.mails).toHaveLength(2);

    // 7. Day 8: due, but unapproved -> still nothing. A person approves that text -> it goes.
    await runCampaignTick(deps(new Date(t0.getTime() + 8 * DAY)));
    expect(sink.mails).toHaveLength(2);
    await approveFollowUp(review.id, user.id);
    await runCampaignTick(deps(new Date(t0.getTime() + 8 * DAY)));
    expect(sink.mails).toHaveLength(3);
    const m3 = sink.mails[2];
    expect(m3.headers.subject).toBe("One more thought on reminders");
    expect(m3.body).toContain("Hamington 68000");
    expect(m3.headers["list-unsubscribe"]).toBeDefined();

    // 8. Nothing further is pending, and the audit trail names who approved what.
    expect(await db.followUp.count({ where: { campaignId: campaign.id, status: "SCHEDULED" } })).toBe(0);
    const audits = await db.auditLog.findMany({ where: { action: { in: ["outreach.approve", "outreach.send", "outreach_campaign.followup_send", "followup.approve", "outreach_campaign.approve_template", "outreach_campaign.launch"] } } });
    expect(audits.length).toBeGreaterThanOrEqual(6);
    expect(audits.every((a) => a.userId === user.id)).toBe(true);
  });

  it("the sandbox is real SMTP: the same provider object the app uses reaches it", async () => {
    const provider = new SmtpProvider({ host: "127.0.0.1", port: sink.port, user: "sandbox", password: "sandbox", from: "sales@vertixes.example" });
    const r = await provider.send({ to: "x@example.test", subject: "ping", body: "hello" });
    expect(r.messageId).toBeTruthy();
    expect(sink.mails.at(-1)?.headers.subject).toBe("ping");
  });
});
