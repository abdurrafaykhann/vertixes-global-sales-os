import { afterAll, beforeEach, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import { recoverStuckWork, type RecoveryDeps } from "./job-recovery";

const MIN = 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms);

function fakeDeps() {
  const jobs: string[] = [];
  const research: string[] = [];
  const deps: RecoveryDeps = {
    startJobRunner: async (id) => void jobs.push(id),
    startResearchRunner: async (id) => void research.push(id),
  };
  return { deps, jobs, research };
}

async function company() {
  return db.company.create({ data: { name: "Recovery Test Co" } });
}

describeDb("recovery sweep against real Postgres", () => {
  beforeEach(async () => {
    await resetDb();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it("restarts a RUNNING job that has gone quiet and holds no lease (the killed-server case)", async () => {
    const stalled = await db.backgroundJob.create({
      data: { kind: "QUALIFY", leadIds: ["a"], totalCount: 1, status: "RUNNING", lastTickAt: ago(30 * MIN) },
    });
    const { deps, jobs } = fakeDeps();
    const summary = await recoverStuckWork(deps);
    expect(jobs).toEqual([stalled.id]);
    expect(summary.restartedJobs).toEqual([stalled.id]);
  });

  it("restarts a QUEUED job that never ticked once it is old enough (the start request never landed)", async () => {
    const old = await db.backgroundJob.create({ data: { kind: "QUALIFY", leadIds: ["a"], totalCount: 1, createdAt: ago(30 * MIN) } });
    const fresh = await db.backgroundJob.create({ data: { kind: "QUALIFY", leadIds: ["b"], totalCount: 1 } });
    const { deps, jobs } = fakeDeps();
    await recoverStuckWork(deps);
    expect(jobs).toEqual([old.id]); // a brand-new queued job is left alone
    expect(jobs).not.toContain(fresh.id);
  });

  it("never touches work that is healthy: recent ticks, live leases, or already finished", async () => {
    await db.backgroundJob.create({ data: { kind: "QUALIFY", leadIds: ["a"], totalCount: 1, status: "RUNNING", lastTickAt: ago(1 * MIN) } });
    await db.backgroundJob.create({
      data: { kind: "QUALIFY", leadIds: ["b"], totalCount: 1, status: "RUNNING", lastTickAt: ago(30 * MIN), leaseUntil: new Date(Date.now() + 5 * MIN) },
    });
    await db.backgroundJob.create({ data: { kind: "QUALIFY", leadIds: ["c"], totalCount: 1, status: "COMPLETED", lastTickAt: ago(60 * MIN) } });
    await db.backgroundJob.create({ data: { kind: "QUALIFY", leadIds: ["d"], totalCount: 1, status: "FAILED", lastTickAt: ago(60 * MIN) } });
    const { deps, jobs } = fakeDeps();
    const summary = await recoverStuckWork(deps);
    expect(jobs).toEqual([]);
    expect(summary).toMatchObject({ restartedJobs: [], restartedResearch: [], abandonedResearch: [] });
  });

  it("does restart a quiet job whose lease has EXPIRED (a worker died holding it)", async () => {
    const job = await db.backgroundJob.create({
      data: { kind: "QUALIFY", leadIds: ["a"], totalCount: 1, status: "RUNNING", lastTickAt: ago(30 * MIN), leaseUntil: ago(20 * MIN) },
    });
    const { deps, jobs } = fakeDeps();
    await recoverStuckWork(deps);
    expect(jobs).toEqual([job.id]);
  });

  it("restarts a stalled research run, but gives up on one that has been dead for over an hour", async () => {
    const co = await company();
    const lead = await db.lead.create({ data: { companyId: co.id, researchStatus: "PENDING" } });
    const recent = await db.workflowRun.create({ data: { workflowType: "COMPANY_RESEARCH", companyId: co.id, leadId: lead.id, status: "RUNNING" } });
    const dead = await db.workflowRun.create({ data: { workflowType: "COMPANY_RESEARCH", companyId: co.id, leadId: lead.id, status: "RUNNING" } });
    // updatedAt is auto-managed, so age the rows with raw SQL. Prisma stores DateTime as UTC in a
    // timestamp-WITHOUT-zone column, so convert explicitly or the machine's timezone shifts the value.
    const setUpdatedAt = (id: string, at: Date) =>
      db.$executeRaw`UPDATE "WorkflowRun" SET "updatedAt" = (${at.toISOString()}::timestamptz AT TIME ZONE 'UTC') WHERE id = ${id}`;
    await setUpdatedAt(recent.id, ago(20 * MIN));
    await setUpdatedAt(dead.id, ago(3 * 60 * MIN));

    const { deps, research } = fakeDeps();
    const summary = await recoverStuckWork(deps);

    expect(research).toEqual([recent.id]);
    expect(summary.abandonedResearch).toEqual([dead.id]);
    const abandoned = await db.workflowRun.findUniqueOrThrow({ where: { id: dead.id } });
    expect(abandoned).toMatchObject({ status: "FAILED", leaseUntil: null });
    expect(abandoned.errorMessage).toMatch(/abandoned/i);
    expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).researchStatus).toBe("FAILED");
  });

  it("one failing restart is reported and does not stop the others", async () => {
    const a = await db.backgroundJob.create({ data: { kind: "QUALIFY", leadIds: ["a"], totalCount: 1, status: "RUNNING", lastTickAt: ago(30 * MIN) } });
    const b = await db.backgroundJob.create({ data: { kind: "QUALIFY", leadIds: ["b"], totalCount: 1, status: "RUNNING", lastTickAt: ago(40 * MIN) } });
    const started: string[] = [];
    const summary = await recoverStuckWork({
      startJobRunner: async (id) => {
        if (id === a.id) throw new Error("runtime unavailable");
        started.push(id);
      },
      startResearchRunner: async () => {},
    });
    expect(started).toEqual([b.id]);
    expect(summary.restartedJobs).toEqual([b.id]);
    expect(summary.errors).toEqual([expect.stringContaining("runtime unavailable")]);
  });

  it("respects a custom stall threshold", async () => {
    const job = await db.backgroundJob.create({ data: { kind: "QUALIFY", leadIds: ["a"], totalCount: 1, status: "RUNNING", lastTickAt: ago(2 * MIN) } });
    const { deps, jobs } = fakeDeps();
    await recoverStuckWork(deps, { stallAfterMs: 5 * MIN });
    expect(jobs).toEqual([]);
    await recoverStuckWork(deps, { stallAfterMs: 1 * MIN });
    expect(jobs).toEqual([job.id]);
  });
});
