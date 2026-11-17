import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import { runBackgroundJobTick, TICK_LEASE_MS, type JobResultEntry, type StageResult, type TickDeps } from "./background-job-tick";

const entry = (leadId: string, ok = true): JobResultEntry => ({ leadId, companyName: `Co ${leadId}`, ok, error: ok ? null : "boom" });
const done = (leadId: string, ok = true): StageResult => ({ leadDone: true, entry: entry(leadId, ok) });

/** A stage processor whose behaviour per call is scripted; records every call. */
function scripted(steps: Array<(leadId: string) => Promise<StageResult> | StageResult>) {
  const calls: string[] = [];
  const deps: TickDeps = {
    processOneStage: async (_kind, leadId) => {
      const step = steps[Math.min(calls.length, steps.length - 1)];
      calls.push(leadId);
      return step(leadId);
    },
  };
  return { deps, calls };
}

async function makeJob(leadIds: string[], kind: "QUALIFY" | "AUTO_PIPELINE" = "QUALIFY") {
  return db.backgroundJob.create({ data: { kind, leadIds, totalCount: leadIds.length } });
}
const reload = (id: string) => db.backgroundJob.findUniqueOrThrow({ where: { id } });
const results = (job: { results: unknown }) => (job.results as JobResultEntry[] | null) ?? [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describeDb("background job tick engine against real Postgres", () => {
  beforeEach(async () => {
    await resetDb();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it("works through every lead one tick at a time, then reports finished", async () => {
    const job = await makeJob(["a", "b", "c"]);
    const { deps, calls } = scripted([(id) => done(id)]);

    expect(await runBackgroundJobTick(job.id, deps)).toBe("continue");
    expect(await runBackgroundJobTick(job.id, deps)).toBe("continue");
    expect(await runBackgroundJobTick(job.id, deps)).toBe("finished");

    const final = await reload(job.id);
    expect(calls).toEqual(["a", "b", "c"]);
    expect(final).toMatchObject({ status: "COMPLETED", processedCount: 3, succeededCount: 3, failedCount: 0, leaseUntil: null, currentLeadId: null });
    expect(results(final).map((r) => r.leadId)).toEqual(["a", "b", "c"]);
    expect(final.completedAt).not.toBeNull();
  });

  it("records failures per lead without stopping the job", async () => {
    const job = await makeJob(["a", "b"]);
    const { deps } = scripted([(id) => done(id, false), (id) => done(id, true)]);
    await runBackgroundJobTick(job.id, deps);
    await runBackgroundJobTick(job.id, deps);
    expect(await reload(job.id)).toMatchObject({ status: "COMPLETED", succeededCount: 1, failedCount: 1, processedCount: 2 });
  });

  it("keeps working one multi-stage lead before moving on, counting it only once", async () => {
    const job = await makeJob(["a", "b"], "AUTO_PIPELINE");
    const more: StageResult = { leadDone: false };
    const { deps, calls } = scripted([() => more, () => more, (id) => done(id), (id) => done(id)]);

    await runBackgroundJobTick(job.id, deps);
    expect(await reload(job.id)).toMatchObject({ currentLeadId: "a", processedCount: 0, leaseUntil: null });
    await runBackgroundJobTick(job.id, deps);
    expect((await reload(job.id)).processedCount).toBe(0);
    await runBackgroundJobTick(job.id, deps); // a finishes
    expect((await reload(job.id)).processedCount).toBe(1);
    await runBackgroundJobTick(job.id, deps); // b

    expect(calls).toEqual(["a", "a", "a", "b"]);
    expect((await reload(job.id)).status).toBe("COMPLETED");
  });

  describe("double-fire: two workers on the same job at once", () => {
    it("the second worker backs off while the first holds the lease, and the lead is processed exactly once", async () => {
      const job = await makeJob(["a"]);
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const slow = scripted([async (id) => (await gate, done(id))]);
      const second = scripted([(id) => done(id)]);

      const first = runBackgroundJobTick(job.id, slow.deps); // claims the lease, then waits on the gate
      await sleep(300);
      expect((await reload(job.id)).leaseUntil).not.toBeNull();

      expect(await runBackgroundJobTick(job.id, second.deps)).toBe("busy");
      expect(second.calls).toEqual([]); // the second worker did NO work

      release();
      expect(await first).toBe("finished");
      const final = await reload(job.id);
      expect(slow.calls).toEqual(["a"]);
      expect(results(final)).toHaveLength(1);
      expect(final.processedCount).toBe(1);
    });

    it("many simultaneous workers: exactly one wins each tick and no result is lost or duplicated", async () => {
      const leads = ["l1", "l2", "l3", "l4", "l5"];
      const job = await makeJob(leads);
      const processed: string[] = [];
      const deps: TickDeps = {
        processOneStage: async (_k, id) => {
          processed.push(id);
          await sleep(40);
          return done(id);
        },
      };

      // 6 workers hammer the job until it finishes.
      const worker = async () => {
        for (let i = 0; i < 400; i++) {
          const outcome = await runBackgroundJobTick(job.id, deps);
          if (outcome === "finished") return;
          if (outcome === "busy") await sleep(15);
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));

      const final = await reload(job.id);
      expect(final.status).toBe("COMPLETED");
      expect(processed.sort()).toEqual([...leads].sort()); // each lead exactly once
      expect(results(final).map((r) => r.leadId).sort()).toEqual([...leads].sort());
      expect(final.processedCount).toBe(5);
    });
  });

  it("stress: 10 workers with random timing over 20 leads — every lead exactly once, results intact", async () => {
    const leads = Array.from({ length: 20 }, (_, i) => `s${i + 1}`);
    const job = await makeJob(leads);
    const processed: string[] = [];
    const deps: TickDeps = {
      processOneStage: async (_k, id) => {
        processed.push(id);
        await sleep(Math.random() * 25); // jitter so workers interleave differently every run
        return done(id);
      },
    };
    const worker = async () => {
      for (let i = 0; i < 2000; i++) {
        const outcome = await runBackgroundJobTick(job.id, deps);
        if (outcome === "finished") return;
        await sleep(Math.random() * 10);
      }
    };
    await Promise.all(Array.from({ length: 10 }, worker));

    const final = await reload(job.id);
    expect(final.status).toBe("COMPLETED");
    expect(processed.sort()).toEqual([...leads].sort());
    expect(results(final).map((r) => r.leadId).sort()).toEqual([...leads].sort());
    expect(final).toMatchObject({ processedCount: 20, succeededCount: 20, failedCount: 0, leaseUntil: null });
  });

  describe("killed mid-stage", () => {
    it("a stage that throws releases the lease and writes nothing, so the retry resumes the same lead", async () => {
      const job = await makeJob(["a", "b"]);
      const { deps, calls } = scripted([() => { throw new Error("worker crashed"); }, (id) => done(id), (id) => done(id)]);

      await expect(runBackgroundJobTick(job.id, deps)).rejects.toThrow("worker crashed");
      const mid = await reload(job.id);
      expect(mid.leaseUntil).toBeNull(); // freed immediately, no waiting for expiry
      expect(results(mid)).toEqual([]); // nothing half-recorded
      expect(mid.processedCount).toBe(0);

      expect(await runBackgroundJobTick(job.id, deps)).toBe("continue"); // retry: same lead again
      expect(calls).toEqual(["a", "a"]);
      expect(results(await reload(job.id)).map((r) => r.leadId)).toEqual(["a"]);
    });

    it("a worker that died holding the lease blocks others only until the lease expires", async () => {
      const job = await makeJob(["a"]);
      const { deps, calls } = scripted([(id) => done(id)]);

      // Simulate a dead worker: lease still in the future, nobody running.
      await db.backgroundJob.update({ where: { id: job.id }, data: { status: "RUNNING", leaseUntil: new Date(Date.now() + TICK_LEASE_MS) } });
      expect(await runBackgroundJobTick(job.id, deps)).toBe("busy");
      expect(calls).toEqual([]);

      // Lease expires -> the job is resumed.
      await db.backgroundJob.update({ where: { id: job.id }, data: { leaseUntil: new Date(Date.now() - 1000) } });
      expect(await runBackgroundJobTick(job.id, deps)).toBe("finished");
      expect(calls).toEqual(["a"]);
    });
  });

  describe("cancellation and lost ownership", () => {
    it("cancelling mid-stage wins: the in-flight tick cannot overwrite it, and later ticks stop", async () => {
      const job = await makeJob(["a", "b"]);
      const { deps, calls } = scripted([
        async (id) => {
          await db.backgroundJob.update({ where: { id: job.id }, data: { status: "FAILED", errorMessage: "Cancelled by user.", completedAt: new Date() } });
          return done(id);
        },
      ]);

      expect(await runBackgroundJobTick(job.id, deps)).toBe("finished");
      const after = await reload(job.id);
      expect(after.status).toBe("FAILED");
      expect(after.errorMessage).toBe("Cancelled by user.");
      expect(results(after)).toEqual([]); // the in-flight result was NOT written over the cancellation

      expect(await runBackgroundJobTick(job.id, deps)).toBe("finished");
      expect(calls).toEqual(["a"]); // never started lead b
    });

    it("a tick that lost its lease cannot clobber the worker that replaced it", async () => {
      const job = await makeJob(["a"]);
      const { deps } = scripted([
        async (id) => {
          // Another worker legitimately took over after our lease lapsed.
          await db.backgroundJob.update({ where: { id: job.id }, data: { leaseUntil: new Date(Date.now() + 999_999) } });
          return done(id);
        },
      ]);

      expect(await runBackgroundJobTick(job.id, deps)).toBe("busy");
      const after = await reload(job.id);
      expect(results(after)).toEqual([]);
      expect(after.status).toBe("RUNNING");
      expect(after.processedCount).toBe(0);
    });
  });

  it("is a no-op for a missing, completed or failed job", async () => {
    const { deps, calls } = scripted([(id) => done(id)]);
    expect(await runBackgroundJobTick("does-not-exist", deps)).toBe("finished");

    const completed = await db.backgroundJob.create({ data: { kind: "QUALIFY", leadIds: ["a"], totalCount: 1, status: "COMPLETED" } });
    const failed = await db.backgroundJob.create({ data: { kind: "QUALIFY", leadIds: ["a"], totalCount: 1, status: "FAILED" } });
    expect(await runBackgroundJobTick(completed.id, deps)).toBe("finished");
    expect(await runBackgroundJobTick(failed.id, deps)).toBe("finished");
    expect(calls).toEqual([]);
  });

  it("an empty job finalises cleanly", async () => {
    const job = await makeJob([]);
    const { deps } = scripted([(id) => done(id)]);
    expect(await runBackgroundJobTick(job.id, deps)).toBe("finished");
    expect((await reload(job.id)).status).toBe("COMPLETED");
  });
});
