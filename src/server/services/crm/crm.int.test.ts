import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import type { Prisma } from "@prisma/client";
import { listLeadsPage, type LeadSortKey, type SortDir, pageOrderBy } from "./lead-pages";
import { changeDealStage, createDeal, DealError, getPipelineSummary, listDealsForLead, timeInStage, updateDeal } from "./deals";
import { addNote, addTask, assignLeadOwner, bulkAssignOwner, CrmError, listNotes, listTasks, setTaskDone } from "./tasks-notes";
import { deleteView, listViews, saveView, MAX_VIEWS_PER_USER } from "./saved-views";
import { COMPANY_CHILD_MODELS, mergeCompanies, MergeError, undoMerge } from "./merge";
import { findDuplicateGroups } from "./duplicates";

let userId: string;
let otherUserId: string;
let seq = 0;

/** Creates a company and a lead; score/createdAt/status let tests build precise orderings. */
async function makeLead(o: { score?: number | null; createdAt?: Date; status?: "NEW" | "QUALIFIED"; name?: string; industry?: string; ownerId?: string | null } = {}) {
  const n = ++seq;
  const company = await db.company.create({ data: { name: o.name ?? `Company ${n}`, domain: `c${n}.example`, industry: o.industry ?? "dentist" } });
  const lead = await db.lead.create({ data: { companyId: company.id, status: o.status ?? "NEW", leadScore: o.score ?? null, ownerId: o.ownerId ?? null, ...(o.createdAt ? { createdAt: o.createdAt } : {}) } });
  return { company, lead };
}

/** Bulk-seeds many leads fast (for volume tests). */
async function seedMany(count: number) {
  const baseTime = new Date("2026-01-01T00:00:00Z").getTime();
  const companies = Array.from({ length: count }, (_, i) => ({ id: `cm${String(i).padStart(6, "0")}`, name: `Seed Company ${i}`, domain: `seed${i}.example`, industry: i % 3 === 0 ? "dentist" : i % 3 === 1 ? "plumber" : "accountant" }));
  for (let i = 0; i < companies.length; i += 2000) await db.company.createMany({ data: companies.slice(i, i + 2000) });
  const leads = companies.map((c, i) => ({
    id: `ld${String(i).padStart(6, "0")}`, companyId: c.id, status: (i % 4 === 0 ? "QUALIFIED" : "NEW") as "QUALIFIED" | "NEW",
    // A third are unscored; scores repeat heavily so ties are exercised.
    leadScore: i % 3 === 0 ? null : i % 50, createdAt: new Date(baseTime + (i % 997) * 60_000),
  }));
  for (let i = 0; i < leads.length; i += 2000) await db.lead.createMany({ data: leads.slice(i, i + 2000) });
}

async function walk(sortBy: LeadSortKey, dir: SortDir, limit: number, extra: Parameters<typeof listLeadsPage>[0] = {}, between?: (pageNo: number) => Promise<void>) {
  const ids: string[] = [];
  let cursor: string | null = null;
  let pageNo = 0;
  do {
    const page: Awaited<ReturnType<typeof listLeadsPage>> = await listLeadsPage({ ...extra, sortBy, sortDir: dir, limit, cursor });
    ids.push(...page.items.map((l) => l.id));
    cursor = page.nextCursor;
    if (between) await between(++pageNo);
  } while (cursor);
  return ids;
}

describeDb("sales CRM against real Postgres", () => {
  beforeEach(async () => {
    await resetDb();
    userId = (await db.user.create({ data: { email: "a@example.test", name: "Alex", passwordHash: "x" } })).id;
    otherUserId = (await db.user.create({ data: { email: "b@example.test", name: "Bo", passwordHash: "x" } })).id;
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  // ─────────────────────────────── pagination ───────────────────────────────

  describe("cursor pagination", () => {
    const SORTS: [LeadSortKey, SortDir][] = [["createdAt", "desc"], ["createdAt", "asc"], ["leadScore", "desc"], ["leadScore", "asc"], ["aiOpportunityScore", "desc"], ["websiteScore", "asc"]];

    it.each(SORTS)("walking pages in %s %s order returns exactly the full ordered list: nothing repeated, nothing skipped, unscored last", async (sortBy, dir) => {
      const t0 = new Date("2026-02-01T00:00:00Z").getTime();
      for (let i = 0; i < 61; i++) {
        // Heavy ties on both the score and the timestamp, and a share of unscored leads.
        const l = await makeLead({ score: i % 4 === 0 ? null : i % 7, createdAt: new Date(t0 + (i % 5) * 1000) });
        if (sortBy === "aiOpportunityScore" || sortBy === "websiteScore") await db.lead.update({ where: { id: l.lead.id }, data: { [sortBy]: i % 3 === 0 ? null : i % 11 } });
      }
      const expected = (await db.lead.findMany({ orderBy: pageOrderBy(sortBy, dir), select: { id: true } })).map((l) => l.id);
      const paged = await walk(sortBy, dir, 7);
      expect(paged).toEqual(expected);
      expect(new Set(paged).size).toBe(61);
    });

    it("pages stay correct while leads are being added: every lead that existed when paging began is seen exactly once", async () => {
      for (let i = 0; i < 80; i++) await makeLead({ score: i % 9, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)) });
      const before = (await db.lead.findMany({ select: { id: true } })).map((l) => l.id);
      // Insert new leads (some newer than everything, some tied) between every page.
      const ids = await walk("createdAt", "desc", 10, {}, async (p) => {
        await makeLead({ score: 3, createdAt: new Date(Date.UTC(2026, 5, 1, 0, 0, p)) });
        await makeLead({ score: 3, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 40)) });
      });
      expect(new Set(ids).size).toBe(ids.length); // never a repeat
      for (const id of before) expect(ids).toContain(id); // never a skip
    });

    it("pages stay correct while leads are deleted", async () => {
      for (let i = 0; i < 50; i++) await makeLead({ score: i % 6 });
      const all = (await db.lead.findMany({ orderBy: pageOrderBy("leadScore", "desc"), select: { id: true, companyId: true } }));
      const first = await listLeadsPage({ sortBy: "leadScore", sortDir: "desc", limit: 10 });
      // Delete a lead the cursor has already passed, and one ahead of it.
      await db.company.delete({ where: { id: all[3].companyId } });
      await db.company.delete({ where: { id: all[30].companyId } });
      const rest: string[] = [];
      let cursor = first.nextCursor;
      while (cursor) {
        const p = await listLeadsPage({ sortBy: "leadScore", sortDir: "desc", limit: 10, cursor });
        rest.push(...p.items.map((l) => l.id));
        cursor = p.nextCursor;
      }
      const expectedRest = all.slice(10).filter((l) => l.id !== all[30].id).map((l) => l.id);
      expect(rest).toEqual(expectedRest);
    });

    it("applies filters together with the cursor, and reports the total only on the first page", async () => {
      for (let i = 0; i < 30; i++) await makeLead({ score: i, status: i % 2 === 0 ? "QUALIFIED" : "NEW", industry: i % 3 === 0 ? "plumber" : "dentist" });
      const first = await listLeadsPage({ status: "QUALIFIED", minLeadScore: 10, industry: "dentist", sortBy: "leadScore", sortDir: "desc", limit: 3 });
      const expected = (await db.lead.findMany({ where: { status: "QUALIFIED", leadScore: { gte: 10 }, company: { industry: "dentist" } }, orderBy: pageOrderBy("leadScore", "desc"), select: { id: true } })).map((l) => l.id);
      expect(first.total).toBe(expected.length);
      const ids = await walk("leadScore", "desc", 3, { status: "QUALIFIED", minLeadScore: 10, industry: "dentist" });
      expect(ids).toEqual(expected);
      const second = await listLeadsPage({ status: "QUALIFIED", minLeadScore: 10, industry: "dentist", sortBy: "leadScore", sortDir: "desc", limit: 3, cursor: first.nextCursor });
      expect(second.total).toBeUndefined();
    });

    it("filters by owner, including 'unassigned', and clamps silly limits; a garbage cursor starts from the top", async () => {
      await makeLead({ ownerId: userId, score: 1 });
      await makeLead({ ownerId: userId, score: 2 });
      await makeLead({ ownerId: otherUserId, score: 3 });
      await makeLead({ score: 4 });
      expect((await listLeadsPage({ ownerId: userId })).items).toHaveLength(2);
      expect((await listLeadsPage({ ownerId: "none" })).items).toHaveLength(1);
      expect((await listLeadsPage({ limit: 0 })).items.length).toBe(1);
      expect((await listLeadsPage({ limit: 99999 })).items).toHaveLength(4);
      expect((await listLeadsPage({ cursor: "garbage", limit: 2 })).items).toHaveLength(2);
    });
  });

  describe("volume: 10,000 leads", () => {
    it("pages, filters and sorts quickly, and a full walk is still exact", async () => {
      await seedMany(10_000);
      const time = async <T>(f: () => Promise<T>) => {
        const t = performance.now();
        const r = await f();
        return { r, ms: performance.now() - t };
      };

      // Warm the connection and plan cache, then measure.
      await listLeadsPage({ limit: 50 });
      const first = await time(() => listLeadsPage({ sortBy: "createdAt", sortDir: "desc", limit: 50 }));
      const scored = await time(() => listLeadsPage({ sortBy: "leadScore", sortDir: "desc", limit: 50 }));
      // A deep page costs the same as the first (that is the point of a cursor).
      let cursor = scored.r.nextCursor;
      for (let i = 0; i < 100 && cursor; i++) cursor = (await listLeadsPage({ sortBy: "leadScore", sortDir: "desc", limit: 50, cursor })).nextCursor;
      const deep = await time(() => listLeadsPage({ sortBy: "leadScore", sortDir: "desc", limit: 50, cursor }));
      const filtered = await time(() => listLeadsPage({ status: "QUALIFIED", minLeadScore: 25, industry: "dentist", sortBy: "leadScore", sortDir: "desc", limit: 50 }));
      const searched = await time(() => listLeadsPage({ search: "seed company 77", limit: 50 }));

      expect(first.r.total).toBe(10_000);
      expect(first.ms).toBeLessThan(1500);
      expect(scored.ms).toBeLessThan(1500);
      expect(deep.ms).toBeLessThan(1500);
      expect(filtered.ms).toBeLessThan(1500);
      expect(searched.ms).toBeLessThan(1500);
      expect(filtered.r.items.every((l) => l.status === "QUALIFIED" && (l.leadScore ?? 0) >= 25)).toBe(true);
      expect(searched.r.items.length).toBeGreaterThan(0);

      // Report what it actually took, so a regression is visible in the test output.
      console.log(`10k leads: first page ${first.ms.toFixed(0)}ms, by score ${scored.ms.toFixed(0)}ms, deep page ${deep.ms.toFixed(0)}ms, filtered ${filtered.ms.toFixed(0)}ms, search ${searched.ms.toFixed(0)}ms`);

      const all = await walk("leadScore", "desc", 200);
      expect(all).toHaveLength(10_000);
      expect(new Set(all).size).toBe(10_000);
    }, 120_000);
  });

  // ─────────────────────────────── deals ───────────────────────────────

  describe("deals", () => {
    it("opens in Qualifying with a history row, moves through stages recording each, and closing/reopening stamps closedAt", async () => {
      const { lead } = await makeLead();
      const deal = await createDeal(lead.id, { name: "Reminder automation", valueMinor: 120_000 }, userId);
      expect(deal).toMatchObject({ stage: "QUALIFYING", currency: "GBP", ownerId: userId, closedAt: null });

      const t1 = new Date("2026-03-01T00:00:00Z");
      const t2 = new Date("2026-03-04T00:00:00Z");
      await db.dealStageHistory.updateMany({ where: { dealId: deal.id }, data: { changedAt: t1 } });
      await changeDealStage(deal.id, "PROPOSAL", userId, t2);
      const won = await changeDealStage(deal.id, "WON", userId, new Date("2026-03-10T00:00:00Z"));
      expect(won.closedAt).not.toBeNull();

      const full = (await listDealsForLead(lead.id))[0];
      expect(full.history.map((h) => [h.fromStage, h.toStage])).toEqual([[null, "QUALIFYING"], ["QUALIFYING", "PROPOSAL"], ["PROPOSAL", "WON"]]);
      const d = timeInStage(full.history, new Date("2026-03-10T00:00:00Z"));
      expect(d.find((x) => x.stage === "QUALIFYING")?.ms).toBe(3 * 86_400_000);
      expect(d.find((x) => x.stage === "PROPOSAL")?.ms).toBe(6 * 86_400_000);

      const reopened = await changeDealStage(deal.id, "NEGOTIATION", userId);
      expect(reopened.closedAt).toBeNull();
    });

    it("refuses nonsense: moving to the stage it's already in, negative or fractional values, bad currency, no name", async () => {
      const { lead } = await makeLead();
      const deal = await createDeal(lead.id, { name: "X" }, userId);
      await expect(changeDealStage(deal.id, "QUALIFYING", userId)).rejects.toThrow(DealError);
      await expect(createDeal(lead.id, { name: "Y", valueMinor: -5 }, userId)).rejects.toThrow(/whole number/);
      await expect(createDeal(lead.id, { name: "Y", valueMinor: 10.5 }, userId)).rejects.toThrow(/whole number/);
      await expect(createDeal(lead.id, { name: "Y", currency: "pounds" }, userId)).rejects.toThrow(/3-letter/);
      await expect(createDeal(lead.id, { name: "  " }, userId)).rejects.toThrow(/needs a name/);
      await expect(createDeal("nope", { name: "Z" }, userId)).rejects.toThrow(/Lead not found/);
      await expect(updateDeal(deal.id, { valueMinor: 2500 }, userId)).resolves.toMatchObject({ valueMinor: 2500 });
    });

    it("summarises open and won value and the win rate from stored deals", async () => {
      const { lead } = await makeLead();
      const a = await createDeal(lead.id, { name: "A", valueMinor: 1000 }, userId);
      const b = await createDeal(lead.id, { name: "B", valueMinor: 2000 }, userId);
      const c = await createDeal(lead.id, { name: "C", valueMinor: 500 }, userId);
      await changeDealStage(a.id, "WON", userId);
      await changeDealStage(b.id, "LOST", userId);
      expect(await getPipelineSummary()).toMatchObject({ openCount: 1, openValueMinor: 500, wonCount: 1, wonValueMinor: 1000, lostCount: 1, winRate: 0.5 });
      void c;
    });

    it("every stage change is audited and shows in the lead's activity feed with who did it", async () => {
      const { lead } = await makeLead();
      const deal = await createDeal(lead.id, { name: "A" }, userId);
      await changeDealStage(deal.id, "PROPOSAL", userId);
      expect(await db.auditLog.count({ where: { action: "deal.stage", userId } })).toBe(1);
      const feed = await db.activity.findMany({ where: { leadId: lead.id } });
      expect(feed.some((a) => a.message.includes("moved from Qualifying to Proposal") && a.actorUserId === userId)).toBe(true);
    });
  });

  // ─────────────────────────────── tasks, notes, owners ───────────────────────────────

  describe("tasks, notes and owners", () => {
    it("notes keep their author and refuse empty or oversized text", async () => {
      const { lead } = await makeLead();
      await addNote(lead.id, "  Spoke to the practice manager.  ", userId);
      const notes = await listNotes(lead.id);
      expect(notes[0]).toMatchObject({ body: "Spoke to the practice manager.", author: { id: userId } });
      await expect(addNote(lead.id, "   ", userId)).rejects.toThrow(CrmError);
      await expect(addNote(lead.id, "x".repeat(5001), userId)).rejects.toThrow(/at most/);
    });

    it("tasks default to the creator, list open work with overdue first, and ticking one off removes it from open views", async () => {
      const { lead } = await makeLead();
      const now = new Date("2026-03-10T10:00:00Z");
      const late = await addTask(lead.id, { title: "Late", dueAt: new Date("2026-03-01T00:00:00Z") }, userId);
      await addTask(lead.id, { title: "Soon", dueAt: new Date("2026-03-20T00:00:00Z") }, userId);
      await addTask(lead.id, { title: "Someday" }, userId);
      await addTask(lead.id, { title: "Theirs", dueAt: new Date("2026-03-02T00:00:00Z"), assigneeId: otherUserId }, userId);

      expect((await listTasks("mine", userId, now)).map((t) => t.title)).toEqual(["Late", "Soon", "Someday"]);
      expect((await listTasks("overdue", userId, now)).map((t) => t.title)).toEqual(["Late", "Theirs"]);
      expect((await listTasks("all", userId, now)).length).toBe(4);

      await setTaskDone(late.id, true, userId);
      expect((await listTasks("mine", userId, now)).map((t) => t.title)).toEqual(["Soon", "Someday"]);
      expect((await listTasks("done", userId, now)).map((t) => t.title)).toEqual(["Late"]);
      await setTaskDone(late.id, false, userId);
      expect((await listTasks("done", userId, now))).toHaveLength(0);
    });

    it("assigning an owner, singly and in bulk, is recorded with who did it", async () => {
      const a = await makeLead();
      const b = await makeLead();
      await assignLeadOwner(a.lead.id, otherUserId, userId);
      expect((await db.lead.findUniqueOrThrow({ where: { id: a.lead.id } })).ownerId).toBe(otherUserId);
      expect(await bulkAssignOwner([a.lead.id, b.lead.id], userId, userId)).toBe(2);
      expect((await db.lead.findMany({ where: { ownerId: userId } })).length).toBe(2);
      expect(await bulkAssignOwner([a.lead.id], null, userId)).toBe(1);
      expect(await db.auditLog.count({ where: { action: { in: ["lead.assign_owner", "lead.bulk_assign_owner"] } } })).toBe(3);
    });
  });

  // ─────────────────────────────── saved views ───────────────────────────────

  describe("saved views", () => {
    it("are private by default, visible to others only when shared, and only deletable by their owner", async () => {
      const mine = await saveView({ name: "Hot dentists", query: { industry: "dentist", minLeadScore: 60, sortBy: "leadScore", sortDir: "desc" } }, userId);
      const shared = await saveView({ name: "Team view", query: { status: "NEW" }, shared: true }, otherUserId);
      expect((await listViews(userId)).map((v) => v.name)).toEqual(["Hot dentists", "Team view"]);
      expect((await listViews(otherUserId)).map((v) => v.name)).toEqual(["Team view"]);
      await expect(deleteView(mine.id, otherUserId)).rejects.toThrow(/isn't yours/);
      await expect(deleteView(shared.id, userId)).rejects.toThrow(/isn't yours/);
      await deleteView(mine.id, userId);
      expect(await listViews(userId)).toHaveLength(1);
    });

    it("reject invalid queries on the way in, and a stale stored query is dropped on the way out rather than breaking the list", async () => {
      await expect(saveView({ name: "Bad", query: { sortBy: "passwordHash" } }, userId)).rejects.toThrow(/isn't valid/);
      await expect(saveView({ name: "  ", query: {} }, userId)).rejects.toThrow(/name/);
      await db.savedView.create({ data: { name: "Stale", query: { sortBy: "removedColumn" } as Prisma.InputJsonValue, ownerId: userId } });
      await saveView({ name: "Fine", query: { status: "NEW" } }, userId);
      expect((await listViews(userId)).map((v) => v.name)).toEqual(["Fine"]);
    });

    it("caps how many a person can keep", async () => {
      for (let i = 0; i < MAX_VIEWS_PER_USER; i++) await db.savedView.create({ data: { name: `v${i}`, query: {} as Prisma.InputJsonValue, ownerId: userId } });
      await expect(saveView({ name: "one too many", query: {} }, userId)).rejects.toThrow(/at most/);
    });
  });

  // ─────────────────────────────── duplicates and merge ───────────────────────────────

  describe("merging companies", () => {
    /** A company with at least one row in a representative spread of the tables that point at it. */
    async function richCompany(name: string, domain: string, opts: { website?: string | null; industry?: string | null } = {}) {
      const company = await db.company.create({ data: { name, domain, website: opts.website ?? null, industry: opts.industry ?? null } });
      const contact = await db.contact.create({ data: { companyId: company.id, name: `${name} contact`, email: `hi@${domain}` } });
      const lead = await db.lead.create({ data: { companyId: company.id, status: "OUTREACH", leadScore: 70 } });
      const report = await db.researchReport.create({ data: { companyId: company.id, unknowns: [] } });
      const opp = await db.opportunity.create({
        data: { companyId: company.id, leadId: lead.id, researchReportId: report.id, businessFitScore: 1, problemSeverityScore: 1, solutionFitScore: 1, budgetPotentialScore: 1, evidenceConfidenceScore: 1, contactabilityScore: 1, totalScore: 50, tier: "HIGH", weightsSnapshot: {} },
      });
      const outreach = await db.outreach.create({ data: { opportunityId: opp.id, leadId: lead.id, companyId: company.id, contactId: contact.id, status: "SENT", subject: "s", body: "b", citedFacts: ["x"], sentAt: new Date() } });
      const conv = await db.conversation.create({ data: { outreachId: outreach.id, leadId: lead.id, companyId: company.id } });
      await db.message.create({ data: { conversationId: conv.id, direction: "INBOUND", body: "reply" } });
      const meeting = await db.meeting.create({ data: { companyId: company.id, leadId: lead.id, title: "Intro", source: "MANUAL" } });
      const task = await db.task.create({ data: { title: "Call", leadId: lead.id, companyId: company.id } });
      const note = await db.note.create({ data: { body: "n", leadId: lead.id, companyId: company.id } });
      const deal = await db.deal.create({ data: { name: "D", leadId: lead.id, companyId: company.id } });
      await db.activity.create({ data: { companyId: company.id, leadId: lead.id, type: "NOTE", message: `Activity for ${name}` } });
      await db.fieldProvenance.create({ data: { entityType: "Company", entityId: company.id, field: "industry", value: "dentist", status: "UNVERIFIED", method: "USER_ENTERED" } });
      return { company, contact, lead, report, opp, outreach, conv, meeting, task, note, deal };
    }

    const countAll = async (companyId: string) => {
      const out: Record<string, number> = {};
      for (const m of COMPANY_CHILD_MODELS) {
        const d = (db as unknown as Record<string, { count(a: unknown): Promise<number> }>)[m.charAt(0).toLowerCase() + m.slice(1)];
        out[m] = await d.count({ where: { companyId } });
      }
      return out;
    };

    it("moves every record to the kept company, leaving none behind in ANY table that references a company", async () => {
      const keep = await richCompany("Ely Dental", "ely-dental.example");
      const dup = await richCompany("Ely Dental Ltd", "ely-dental.co.uk");
      const dupBefore = await countAll(dup.company.id);
      const keepBefore = await countAll(keep.company.id);
      expect(Object.values(dupBefore).some((n) => n > 0)).toBe(true);

      await mergeCompanies(keep.company.id, dup.company.id, userId);

      expect(await db.company.findUnique({ where: { id: dup.company.id } })).toBeNull();
      const after = await countAll(keep.company.id);
      for (const m of COMPANY_CHILD_MODELS) {
        // Folded leads are merged into the kept lead, so Lead may be one row (its children moved over instead).
        if (m === "Lead") continue;
        // The merge itself leaves one note in the kept company's activity feed.
        const extra = m === "Activity" ? 1 : 0;
        expect(after[m], m).toBe(keepBefore[m] + dupBefore[m] + extra);
      }
      expect(after.Lead).toBe(1);
      // The folded lead's own children now hang off the kept lead.
      expect(await db.opportunity.count({ where: { leadId: keep.lead.id } })).toBe(2);
      expect(await db.outreach.count({ where: { leadId: keep.lead.id } })).toBe(2);
      expect(await db.conversation.count({ where: { leadId: keep.lead.id } })).toBe(2);
      expect(await db.message.count()).toBe(2); // the replies survive (they hang off the conversations)
      expect(await db.deal.count({ where: { leadId: keep.lead.id } })).toBe(2);
      expect(await db.fieldProvenance.count({ where: { entityType: "Company", entityId: dup.company.id } })).toBe(0);
    });

    it("fills only the gaps on the kept company and never overwrites anything", async () => {
      const keep = await richCompany("Acme", "acme.example", { website: "https://acme.example", industry: null });
      const dup = await richCompany("Acme Ltd", "acme-ltd.example", { website: "https://other.example", industry: "plumber" });
      await mergeCompanies(keep.company.id, dup.company.id, userId);
      expect(await db.company.findUniqueOrThrow({ where: { id: keep.company.id } })).toMatchObject({ website: "https://acme.example", industry: "plumber", domain: "acme.example" });
    });

    it("keeps leads for different campaigns separate and folds only the clashing ones", async () => {
      const keep = await richCompany("Acme", "acme.example");
      const dup = await richCompany("Acme Ltd", "acme-ltd.example");
      const camp = await db.campaign.create({ data: { name: "C", industry: "x", location: "y", targetLeadCount: 5 } });
      await db.lead.update({ where: { id: dup.lead.id }, data: { campaignId: camp.id } }); // different campaign: no clash
      await mergeCompanies(keep.company.id, dup.company.id, userId);
      expect(await db.lead.count({ where: { companyId: keep.company.id } })).toBe(2);
      expect(await db.opportunity.count({ where: { companyId: keep.company.id } })).toBe(2);
    });

    it("can be undone completely: the company comes back as it was and its records go home, including the folded lead", async () => {
      const keep = await richCompany("Ely Dental", "ely-dental.example");
      const dup = await richCompany("Ely Dental Ltd", "ely-dental.co.uk", { industry: "dentist" });
      const dupRow = await db.company.findUniqueOrThrow({ where: { id: dup.company.id } });
      const dupBefore = await countAll(dup.company.id);
      const keepBefore = await countAll(keep.company.id);

      const rec = await mergeCompanies(keep.company.id, dup.company.id, userId);
      await undoMerge(rec.id, userId);

      expect(await db.company.findUniqueOrThrow({ where: { id: dup.company.id } })).toEqual(dupRow);
      expect(await countAll(dup.company.id)).toEqual(dupBefore);
      // The kept company is back to its own records, apart from the two notes the merge and the undo left in its feed.
      const keepAfter = await countAll(keep.company.id);
      expect({ ...keepAfter, Activity: 0 }).toEqual({ ...keepBefore, Activity: 0 });
      expect(keepAfter.Activity).toBe(keepBefore.Activity + 2);
      // Specific ids went back to where they were.
      expect((await db.lead.findUniqueOrThrow({ where: { id: dup.lead.id } })).companyId).toBe(dup.company.id);
      expect((await db.opportunity.findUniqueOrThrow({ where: { id: dup.opp.id } })).leadId).toBe(dup.lead.id);
      expect((await db.outreach.findUniqueOrThrow({ where: { id: dup.outreach.id } })).leadId).toBe(dup.lead.id);
      expect((await db.deal.findUniqueOrThrow({ where: { id: dup.deal.id } })).leadId).toBe(dup.lead.id);
      // The value copied onto the kept company is taken off again, and its own provenance row is back.
      expect((await db.company.findUniqueOrThrow({ where: { id: keep.company.id } })).industry).toBeNull();
      expect(await db.fieldProvenance.count({ where: { entityType: "Company", entityId: dup.company.id } })).toBe(1);
      expect(await db.fieldProvenance.count({ where: { entityType: "Company", entityId: keep.company.id } })).toBe(1);
      expect((await db.mergeRecord.findUniqueOrThrow({ where: { id: rec.id } })).undoneAt).not.toBeNull();
      expect(await db.auditLog.count({ where: { action: { in: ["company.merge", "company.merge_undo"] } } })).toBe(2);
    });

    it("records created after the merge stay with the kept company when it is undone", async () => {
      const keep = await richCompany("A", "a.example");
      const dup = await richCompany("A Ltd", "a-ltd.example");
      const rec = await mergeCompanies(keep.company.id, dup.company.id, userId);
      const later = await db.contact.create({ data: { companyId: keep.company.id, name: "Added later" } });
      await undoMerge(rec.id, userId);
      expect((await db.contact.findUniqueOrThrow({ where: { id: later.id } })).companyId).toBe(keep.company.id);
    });

    it("refuses sensible things: the same company twice, a missing one, undoing twice, undoing when the kept company is gone", async () => {
      const keep = await richCompany("A", "a.example");
      const dup = await richCompany("A Ltd", "a-ltd.example");
      await expect(mergeCompanies(keep.company.id, keep.company.id, userId)).rejects.toThrow(MergeError);
      await expect(mergeCompanies(keep.company.id, "missing", userId)).rejects.toThrow(/no longer exists/);
      const rec = await mergeCompanies(keep.company.id, dup.company.id, userId);
      await undoMerge(rec.id, userId);
      await expect(undoMerge(rec.id, userId)).rejects.toThrow(/already been undone/);
      const rec2 = await mergeCompanies(keep.company.id, dup.company.id, userId);
      await db.company.delete({ where: { id: keep.company.id } });
      await expect(undoMerge(rec2.id, userId)).rejects.toThrow(/no longer exists/);
    });

    it("is all-or-nothing: if the last step fails, nothing has moved", async () => {
      const keep = await richCompany("A", "a.example");
      const dup = await richCompany("A Ltd", "a-ltd.example");
      const dupBefore = await countAll(dup.company.id);
      const keepBefore = await countAll(keep.company.id);
      const dupRow = await db.company.findUniqueOrThrow({ where: { id: dup.company.id } });

      // Make the very last write of the merge (the record that makes it undoable) fail inside the database.
      await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION fail_merge() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END; $$ LANGUAGE plpgsql`);
      await db.$executeRawUnsafe(`CREATE TRIGGER fail_merge_trigger BEFORE INSERT ON "MergeRecord" FOR EACH ROW EXECUTE FUNCTION fail_merge()`);
      try {
        await expect(mergeCompanies(keep.company.id, dup.company.id, userId)).rejects.toThrow(/simulated failure/);
      } finally {
        await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS fail_merge_trigger ON "MergeRecord"`);
        await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS fail_merge()`);
      }

      // Everything moved before the failure was rolled back: both companies are exactly as they were.
      expect(await db.company.findUniqueOrThrow({ where: { id: dup.company.id } })).toEqual(dupRow);
      expect(await countAll(dup.company.id)).toEqual(dupBefore);
      expect(await countAll(keep.company.id)).toEqual(keepBefore);
      expect(await db.mergeRecord.count()).toBe(0);
    });

    it("duplicate detection finds the groups in the real tables", async () => {
      await makeLead({ name: "Smile Dental Ltd" });
      await makeLead({ name: "smile dental" });
      const a = await makeLead({ name: "Different One" });
      await db.company.update({ where: { id: a.company.id }, data: { domain: "shared.example" } });
      const b = await makeLead({ name: "Another Name" });
      await db.company.update({ where: { id: b.company.id }, data: { domain: "https://www.shared.example/" } });
      const groups = await findDuplicateGroups();
      expect(groups.map((g) => g.reason).sort()).toEqual(["domain", "name"]);
    });
  });
});
