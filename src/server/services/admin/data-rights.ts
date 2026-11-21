import { db } from "@/server/db";
import { audit } from "@/server/services/audit";
import { AdminError } from "./guard";

/**
 * Data-subject requests for a company and the people at it: a full export, and an erasure that removes the
 * personal data but KEEPS a do-not-contact entry for every contact address, because deleting the record of an
 * unsubscribe would let the next import email them again.
 *
 * Erasure removes: the company, its contacts, leads (with notes, tasks, deals, activity, research), outreach and
 * follow-ups, conversations and messages, stored inbox mail that mentions a contact address or belongs to the
 * company's outreach, meetings, field provenance, and merge records that carry copies of those rows. It keeps:
 * suppression entries, and audit entries (which hold ids and counts, never the person's details). It does not
 * and cannot reach backups or copies already sent to a recipient.
 */

export interface ErasureReport {
  companyId: string;
  suppressedAddresses: number;
  removed: Record<string, number>;
}

const lower = (s: string | null) => (s ? s.trim().toLowerCase() : null);

export async function exportCompanyData(companyId: string, actorId: string) {
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company) throw new AdminError("That company doesn't exist.", 404);
  const [contacts, leads, outreaches, meetings, provenance] = await Promise.all([
    db.contact.findMany({ where: { companyId } }),
    db.lead.findMany({ where: { companyId }, include: { crmNotes: true } }),
    db.outreach.findMany({ where: { companyId }, include: { followUps: true, conversation: { include: { messages: true } } } }),
    db.meeting.findMany({ where: { companyId } }),
    db.fieldProvenance.findMany({ where: { entityId: companyId } }),
  ]);
  const leadIds = leads.map((l) => l.id);
  const outreachIds = outreaches.map((o) => o.id);
  const emails = contacts.map((c) => lower(c.email)).filter((e): e is string => Boolean(e));
  const [tasks, deals, activity, mail] = await Promise.all([
    db.task.findMany({ where: { leadId: { in: leadIds } } }),
    db.deal.findMany({ where: { OR: [{ companyId }, { leadId: { in: leadIds } }] } }),
    db.activity.findMany({ where: { OR: [{ companyId }, { leadId: { in: leadIds } }] } }),
    db.mailMessage.findMany({ where: { OR: [{ outreachId: { in: outreachIds } }, { fromEmail: { in: emails } }, { toEmails: { hasSome: emails } }] } }),
  ]);
  await audit({ actor: "USER", userId: actorId, action: "data.export", entityType: "Company", entityId: companyId, detail: { contacts: contacts.length, leads: leads.length, outreach: outreaches.length } });
  return { exportedAt: new Date().toISOString(), company, contacts, leads, outreach: outreaches, tasks, deals, activity, inboxMail: mail, meetings, provenance };
}

export async function eraseCompany(companyId: string, confirmName: string, actorId: string): Promise<ErasureReport> {
  const company = await db.company.findUnique({ where: { id: companyId }, include: { contacts: { select: { id: true, email: true } } } });
  if (!company) throw new AdminError("That company doesn't exist.", 404);
  if (confirmName.trim().toLowerCase() !== company.name.trim().toLowerCase()) throw new AdminError("Type the company's exact name to confirm.");

  const emails = [...new Set(company.contacts.map((c) => lower(c.email)).filter((e): e is string => Boolean(e)))];

  const report = await db.$transaction(
    async (tx) => {
      const leads = await tx.lead.findMany({ where: { companyId }, select: { id: true } });
      const leadIds = leads.map((l) => l.id);
      const outreach = await tx.outreach.findMany({ where: { companyId }, select: { id: true } });
      const outreachIds = outreach.map((o) => o.id);
      const contactIds = company.contacts.map((c) => c.id);

      // 1. Never contact these people again, before anything is removed.
      let suppressed = 0;
      for (const email of emails) {
        if (await tx.suppressionEntry.findFirst({ where: { email }, select: { id: true } })) continue;
        await tx.suppressionEntry.create({ data: { email, reason: "MANUAL", source: "erasure", note: "Data erasure request. Kept so this address is never contacted again." } });
        suppressed++;
      }

      const removed: Record<string, number> = {};
      const count = (k: string, n: number) => {
        if (n) removed[k] = n;
      };

      // 2. Rows that are not removed by deleting the company, because nothing links them to it by a foreign key
      //    (or the link only clears itself).
      const mailWhere = { OR: [{ outreachId: { in: outreachIds } }, { fromEmail: { in: emails } }, { toEmails: { hasSome: emails } }] };
      const threadIds = [...new Set((await tx.mailMessage.findMany({ where: mailWhere, select: { threadId: true } })).map((m) => m.threadId).filter((t): t is string => Boolean(t)))];
      count("inboxMail", (await tx.mailMessage.deleteMany({ where: mailWhere })).count);
      // Threads keep their own subject line and point at the outreach by id only, so they are removed here
      // (only those left with no messages, so another company's thread is never touched).
      count("inboxThreads", (await tx.mailThread.deleteMany({ where: { OR: [{ id: { in: threadIds }, messages: { none: {} } }, { outreachId: { in: outreachIds }, messages: { none: {} } }] } })).count);
      count("meetings", (await tx.meeting.deleteMany({ where: { OR: [{ companyId }, { leadId: { in: leadIds } }] } })).count);
      count("provenance", (await tx.fieldProvenance.deleteMany({ where: { OR: [{ entityType: "Company", entityId: companyId }, { entityType: "Contact", entityId: { in: contactIds } }, { entityType: "Lead", entityId: { in: leadIds } }] } })).count);
      count("mergeRecords", (await tx.mergeRecord.deleteMany({ where: { OR: [{ primaryCompanyId: companyId }, { mergedCompanyId: companyId }] } })).count);

      // 3. Everything else goes with the company (cascade).
      count("contacts", contactIds.length);
      count("leads", leadIds.length);
      count("outreach", outreachIds.length);
      await tx.company.delete({ where: { id: companyId } });

      return { companyId, suppressedAddresses: suppressed, removed } satisfies ErasureReport;
    },
    { timeout: 30_000 },
  );

  // The audit entry holds ids and counts only: the name and addresses are exactly what was asked to be erased.
  await audit({ actor: "USER", userId: actorId, action: "data.erase", entityType: "Company", entityId: companyId, detail: { suppressedAddresses: report.suppressedAddresses, ...report.removed } });
  return report;
}
