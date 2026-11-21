import bcrypt from "bcryptjs";
import { afterAll, beforeEach, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import { audit } from "@/server/services/audit";
import { AdminError, assertAdmin } from "./guard";
import { createUser, listUsers, updateUser } from "./users";
import { listAudit } from "./audit-log";
import { eraseCompany, exportCompanyData } from "./data-rights";

const NEEDLE_EMAIL = "jo.bloggs@erase-me.example";
const NEEDLE_NAME = "Erase Me Dental Ltd";
let adminId: string;

async function mkUser(email: string, role: "ADMIN" | "MEMBER" | "VIEWER") {
  return db.user.create({ data: { email, name: email.split("@")[0], role, passwordHash: await bcrypt.hash("x-long-enough-password", 4) } });
}

/** A company with a deliberately wide footprint, so erasure has to find personal data everywhere it lives. */
async function seedCompanyGraph() {
  const company = await db.company.create({ data: { name: NEEDLE_NAME, domain: "erase-me.example", industry: "dentist", description: `About ${NEEDLE_NAME}` } });
  const contact = await db.contact.create({ data: { companyId: company.id, name: "Jo Bloggs", email: NEEDLE_EMAIL, jobTitle: "Owner" } });
  const lead = await db.lead.create({ data: { companyId: company.id, status: "REPLIED", leadScore: 70 } });
  await db.note.create({ data: { leadId: lead.id, authorId: adminId, body: `Spoke to ${NEEDLE_EMAIL} about prices` } });
  await db.task.create({ data: { leadId: lead.id, title: `Call ${NEEDLE_NAME}`, createdById: adminId } });
  await db.deal.create({ data: { name: `${NEEDLE_NAME} deal`, leadId: lead.id, companyId: company.id, valueMinor: 5000 } });
  await db.activity.create({ data: { companyId: company.id, leadId: lead.id, type: "LEAD_ADDED", message: `Note about ${NEEDLE_NAME}` } });
  const report = await db.researchReport.create({ data: { companyId: company.id, unknowns: [], summary: `${NEEDLE_NAME} research` } });
  const opp = await db.opportunity.create({
    data: { companyId: company.id, leadId: lead.id, researchReportId: report.id, businessFitScore: 1, problemSeverityScore: 1, solutionFitScore: 1, budgetPotentialScore: 1, evidenceConfidenceScore: 1, contactabilityScore: 1, totalScore: 50, tier: "HIGH", weightsSnapshot: {} },
  });
  const outreach = await db.outreach.create({
    data: { opportunityId: opp.id, leadId: lead.id, companyId: company.id, contactId: contact.id, status: "SENT", subject: `Hello ${NEEDLE_NAME}`, body: `Hi Jo at ${NEEDLE_NAME}`, citedFacts: ["x"], sentAt: new Date(), approvedById: adminId },
  });
  await db.followUp.create({ data: { outreachId: outreach.id, sequenceStep: 1, dayOffset: 3, scheduledFor: new Date(), status: "SCHEDULED" } });
  const conv = await db.conversation.create({ data: { outreachId: outreach.id, leadId: lead.id, companyId: company.id } });
  await db.message.create({ data: { conversationId: conv.id, direction: "INBOUND", body: `Thanks, reply to ${NEEDLE_EMAIL}`, fromEmail: NEEDLE_EMAIL } });
  const thread = await db.mailThread.create({ data: { rootMessageId: "<m1@erase-me.example>", subject: `Re: Hello ${NEEDLE_NAME}`, outreachId: outreach.id, lastMessageAt: new Date() } });
  await db.mailMessage.create({ data: { threadId: thread.id, accountKey: "acct", uid: 1, messageId: "<m1@erase-me.example>", receivedAt: new Date(), fromEmail: NEEDLE_EMAIL, toEmails: ["us@example.test"], subject: "Re", bodyText: `from ${NEEDLE_NAME}`, outreachId: outreach.id } });
  await db.mailMessage.create({ data: { accountKey: "acct", uid: 2, messageId: "<m2@elsewhere.example>", receivedAt: new Date(), fromEmail: "stranger@elsewhere.example", toEmails: [NEEDLE_EMAIL], subject: "Unmatched", bodyText: "unplaced mail that mentions the contact address" } });
  await db.meeting.create({ data: { companyId: company.id, leadId: lead.id, attendeeEmail: NEEDLE_EMAIL, attendeeName: "Jo Bloggs", source: "MANUAL", title: `Intro call with ${NEEDLE_NAME}` } });
  await db.fieldProvenance.create({ data: { entityType: "Contact", entityId: contact.id, field: "email", value: NEEDLE_EMAIL, status: "UNVERIFIED", method: "USER_ENTERED" } });
  await db.fieldProvenance.create({ data: { entityType: "Company", entityId: company.id, field: "name", value: NEEDLE_NAME, status: "UNVERIFIED", method: "USER_ENTERED" } });
  await db.mergeRecord.create({ data: { primaryCompanyId: company.id, mergedCompanyId: "other", mergedCompanyName: NEEDLE_NAME, snapshot: { note: NEEDLE_EMAIL } } });
  return { company, contact, lead };
}

/** Every text, JSON and array column in every table that still contains the needle. */
async function whereNeedleRemains(needle: string): Promise<string[]> {
  const cols = await db.$queryRaw<{ table_name: string; column_name: string }[]>`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type IN ('text', 'character varying', 'jsonb', 'json', 'ARRAY')`;
  const hits: string[] = [];
  for (const c of cols) {
    // Identifiers come from the database's own catalogue, never from a caller.
    const rows = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${c.table_name}" WHERE "${c.column_name}"::text ILIKE $1`, `%${needle}%`);
    if (Number(rows[0].n) > 0) hits.push(`${c.table_name}.${c.column_name}`);
  }
  return hits.sort();
}

describeDb("administration against real Postgres", () => {
  beforeEach(async () => {
    await resetDb();
    adminId = (await mkUser("admin@example.test", "ADMIN")).id;
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  // ───────────────────────────── users and sessions ─────────────────────────────

  it("only an active administrator passes the admin guard", async () => {
    const member = await mkUser("m@example.test", "MEMBER");
    const viewer = await mkUser("v@example.test", "VIEWER");
    await expect(assertAdmin(adminId)).resolves.toBeUndefined();
    await expect(assertAdmin(member.id)).rejects.toMatchObject({ status: 403 });
    await expect(assertAdmin(viewer.id)).rejects.toMatchObject({ status: 403 });
    await expect(assertAdmin("nobody")).rejects.toMatchObject({ status: 403 });
    const second = await mkUser("a2@example.test", "ADMIN");
    await updateUser(second.id, { disabled: true }, adminId);
    await expect(assertAdmin(second.id)).rejects.toMatchObject({ status: 403 });
  });

  it("creates users with a hashed password, rejects duplicates and weak passwords, and never stores the password", async () => {
    const u = await createUser({ email: "  New@Example.TEST ", name: "New Person", role: "VIEWER", password: "a-long-enough-password" }, adminId);
    expect(u.email).toBe("new@example.test");
    const row = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row.passwordHash).not.toContain("a-long-enough-password");
    expect(await bcrypt.compare("a-long-enough-password", row.passwordHash)).toBe(true);
    await expect(createUser({ email: "new@example.test", name: "Dup", role: "MEMBER", password: "a-long-enough-password" }, adminId)).rejects.toMatchObject({ status: 409 });
    await expect(createUser({ email: "x@example.test", name: "X", role: "MEMBER", password: "short" }, adminId)).rejects.toBeInstanceOf(AdminError);
    await expect(createUser({ email: "not-an-email", name: "X", role: "MEMBER", password: "a-long-enough-password" }, adminId)).rejects.toBeInstanceOf(AdminError);
    expect(JSON.stringify(await db.auditLog.findMany())).not.toContain("a-long-enough-password");
  });

  it("changing a role or deactivating bumps the session version, and a reactivation does not", async () => {
    const m = await mkUser("m@example.test", "MEMBER");
    expect((await db.user.findUniqueOrThrow({ where: { id: m.id } })).sessionVersion).toBe(0);
    await updateUser(m.id, { role: "VIEWER" }, adminId);
    expect((await db.user.findUniqueOrThrow({ where: { id: m.id } })).sessionVersion).toBe(1);
    await updateUser(m.id, { disabled: true }, adminId);
    expect((await db.user.findUniqueOrThrow({ where: { id: m.id } })).sessionVersion).toBe(2);
    await updateUser(m.id, { disabled: false }, adminId);
    expect((await db.user.findUniqueOrThrow({ where: { id: m.id } })).sessionVersion).toBe(2);
  });

  it("refuses to demote or deactivate the last administrator, against the real database", async () => {
    const m = await mkUser("m@example.test", "MEMBER");
    await expect(updateUser(adminId, { role: "MEMBER" }, m.id)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/only active administrator/) });
    await expect(updateUser(adminId, { disabled: true }, m.id)).rejects.toMatchObject({ status: 409 });
    expect((await db.user.findUniqueOrThrow({ where: { id: adminId } })).role).toBe("ADMIN");
    await updateUser(m.id, { role: "ADMIN" }, adminId); // now there are two
    await updateUser(adminId, { role: "MEMBER" }, m.id);
    expect((await db.user.findUniqueOrThrow({ where: { id: adminId } })).role).toBe("MEMBER");
  });

  it("two simultaneous demotions can never leave zero administrators", async () => {
    const b = await mkUser("b@example.test", "ADMIN");
    const results = await Promise.allSettled([updateUser(adminId, { role: "MEMBER" }, b.id), updateUser(b.id, { role: "MEMBER" }, adminId)]);
    const admins = await db.user.count({ where: { role: "ADMIN", disabledAt: null } });
    expect(admins).toBeGreaterThanOrEqual(1);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
  });

  it("a missing user gives 404 and user listings never include password hashes", async () => {
    await expect(updateUser("ghost", { disabled: true }, adminId)).rejects.toMatchObject({ status: 404 });
    expect(JSON.stringify(await listUsers())).not.toContain("passwordHash");
  });

  // ───────────────────────────── audit viewer ─────────────────────────────

  it("pages the audit log newest-first without gaps or repeats, and filters", async () => {
    for (let i = 0; i < 7; i++) await audit({ actor: "USER", userId: adminId, action: i % 2 ? "lead.update" : "lead.create", entityType: "Lead", entityId: `l${i}` });
    await audit({ actor: "SYSTEM", action: "vault.rotate", entityType: "Vault", entityId: "v2" });
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof listAudit>> = await listAudit({}, cursor, 3);
      seen.push(...page.rows.map((r) => r.id));
      cursor = page.nextCursor;
    } while (cursor);
    const total = await db.auditLog.count();
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
    expect((await listAudit({ action: "vault" }, null, 50)).rows).toHaveLength(1);
    expect((await listAudit({ entityType: "Lead" }, null, 50)).rows).toHaveLength(7);
    expect((await listAudit({ userId: adminId, action: "update" }, null, 50)).rows).toHaveLength(3);
  });

  // ───────────────────────────── export and erasure ─────────────────────────────

  it("exports everything held about a company, and records who exported it", async () => {
    const { company } = await seedCompanyGraph();
    const data = await exportCompanyData(company.id, adminId);
    expect(data.company.name).toBe(NEEDLE_NAME);
    expect(data.contacts).toHaveLength(1);
    expect(data.leads).toHaveLength(1);
    expect(data.outreach).toHaveLength(1);
    expect(data.outreach[0].conversation?.messages).toHaveLength(1);
    expect(data.inboxMail).toHaveLength(2); // attributed to the outreach, and unmatched mail that names the contact
    expect(data.meetings).toHaveLength(1);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "data.export" } })).userId).toBe(adminId);
    await expect(exportCompanyData("nope", adminId)).rejects.toMatchObject({ status: 404 });
  });

  it("requires the exact company name to erase, and changes nothing when it doesn't match", async () => {
    const { company } = await seedCompanyGraph();
    await expect(eraseCompany(company.id, "wrong name", adminId)).rejects.toBeInstanceOf(AdminError);
    expect(await db.company.count({ where: { id: company.id } })).toBe(1);
    expect(await db.suppressionEntry.count()).toBe(0);
  });

  it("erases the company and every trace of its people, keeps a do-not-contact entry, and logs ids only", async () => {
    const { company } = await seedCompanyGraph();
    expect((await whereNeedleRemains(NEEDLE_EMAIL)).length).toBeGreaterThan(5); // the seed really is spread widely

    const report = await eraseCompany(company.id, `  ${NEEDLE_NAME.toUpperCase()} `, adminId);
    expect(report.suppressedAddresses).toBe(1);

    // Only the deliberate records remain: the do-not-contact entry (and the audit entry made when it was added).
    const remainingEmail = await whereNeedleRemains(NEEDLE_EMAIL);
    expect(remainingEmail.filter((h) => !h.startsWith("SuppressionEntry.") && !h.startsWith("AuditLog."))).toEqual([]);
    const remainingName = await whereNeedleRemains(NEEDLE_NAME);
    expect(remainingName).toEqual([]);

    const sup = await db.suppressionEntry.findFirstOrThrow({ where: { email: NEEDLE_EMAIL } });
    expect(sup.source).toBe("erasure");
    expect(await db.company.count({ where: { id: company.id } })).toBe(0);

    const log = await db.auditLog.findFirstOrThrow({ where: { action: "data.erase" } });
    expect(JSON.stringify(log)).not.toContain(NEEDLE_NAME);
    expect(JSON.stringify(log)).not.toContain(NEEDLE_EMAIL);
    expect(log.userId).toBe(adminId);
  });

  it("doesn't duplicate an existing suppression entry, and leaves other companies untouched", async () => {
    const { company } = await seedCompanyGraph();
    await db.suppressionEntry.create({ data: { email: NEEDLE_EMAIL, reason: "UNSUBSCRIBED", source: "link" } });
    const other = await db.company.create({ data: { name: "Keep Me Ltd", domain: "keep.example" } });
    await db.contact.create({ data: { companyId: other.id, name: "K", email: "k@keep.example" } });
    const report = await eraseCompany(company.id, NEEDLE_NAME, adminId);
    expect(report.suppressedAddresses).toBe(0);
    expect(await db.suppressionEntry.count({ where: { email: NEEDLE_EMAIL } })).toBe(1);
    expect((await db.suppressionEntry.findFirstOrThrow({ where: { email: NEEDLE_EMAIL } })).reason).toBe("UNSUBSCRIBED");
    expect(await db.company.count({ where: { id: other.id } })).toBe(1);
    expect(await db.contact.count({ where: { companyId: other.id } })).toBe(1);
  });
});
