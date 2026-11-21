import { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { audit } from "../audit";
import { logActivity } from "../activity";

/**
 * Company merge: fold a duplicate company into the one you keep, losing nothing, and undo it later.
 *
 * "Losing nothing" is enforced structurally rather than by a hand-kept list: the tables that point at a
 * company (or a lead) are discovered from Prisma's own schema at runtime, so a table added next year is moved
 * too. Every id that moved, the absorbed company exactly as it was, any lead folded into another, and every
 * value copied across are stored in a MergeRecord, which is what makes the merge reversible. Everything runs in
 * one transaction: a merge either completes fully or changes nothing.
 */

export class MergeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MergeError";
  }
}

type Row = Record<string, unknown>;
interface Delegate {
  findMany(args: unknown): Promise<Row[]>;
  findUnique(args: unknown): Promise<Row | null>;
  updateMany(args: unknown): Promise<{ count: number }>;
  create(args: unknown): Promise<Row>;
  deleteMany(args: unknown): Promise<{ count: number }>;
}
type Tx = Prisma.TransactionClient;

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const delegate = (tx: Tx, model: string) => (tx as unknown as Record<string, Delegate>)[lowerFirst(model)];

const MODELS = Prisma.dmmf.datamodel.models;
const hasScalar = (m: (typeof MODELS)[number], f: string) => m.fields.some((x) => x.name === f && x.kind === "scalar");

/** Tables that reference a company by companyId, found from the schema (never a hand-kept list). */
export const COMPANY_CHILD_MODELS = MODELS.filter((m) => m.name !== "Company" && hasScalar(m, "companyId")).map((m) => m.name);
/** Tables that reference a lead by leadId. */
export const LEAD_CHILD_MODELS = MODELS.filter((m) => m.name !== "Lead" && hasScalar(m, "leadId")).map((m) => m.name);

/** Company fields we fill in on the kept company, only where it has nothing, from the absorbed one. */
const FILLABLE = ["website", "domain", "industry", "location", "sizeRange", "description"] as const;

interface FoldedLead {
  lead: Row;
  intoLeadId: string;
  moved: Record<string, string[]>;
}

export interface MergeSnapshot {
  company: Row;
  moved: Record<string, string[]>;
  foldedLeads: FoldedLead[];
  provenanceMoved: string[];
  provenanceDropped: Row[];
  filled: Record<string, unknown>;
}

/** A JSON-safe copy of a row (dates become ISO strings). */
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Turns a stored JSON row back into one Prisma will accept: DateTime fields become Dates again. */
function revive(model: string, row: Row): Row {
  const m = MODELS.find((x) => x.name === model);
  if (!m) return row;
  const out: Row = { ...row };
  for (const f of m.fields) if (f.kind === "scalar" && f.type === "DateTime" && typeof out[f.name] === "string") out[f.name] = new Date(out[f.name] as string);
  return out;
}

async function moveByCompanyId(tx: Tx, model: string, fromId: string, toId: string): Promise<string[]> {
  const d = delegate(tx, model);
  const ids = (await d.findMany({ where: { companyId: fromId }, select: { id: true } })).map((r) => String(r.id));
  if (ids.length) await d.updateMany({ where: { id: { in: ids } }, data: { companyId: toId } });
  return ids;
}

/**
 * Merges `mergedId` into `primaryId`. Returns the record id, which is the handle for undoing it.
 */
export async function mergeCompanies(primaryId: string, mergedId: string, userId: string | null) {
  if (primaryId === mergedId) throw new MergeError("Choose two different companies.");

  const result = await db.$transaction(
    async (tx) => {
      const [primary, merged] = await Promise.all([tx.company.findUnique({ where: { id: primaryId } }), tx.company.findUnique({ where: { id: mergedId } })]);
      if (!primary || !merged) throw new MergeError("One of those companies no longer exists.");

      const snapshot: MergeSnapshot = { company: plain(merged) as Row, moved: {}, foldedLeads: [], provenanceMoved: [], provenanceDropped: [], filled: {} };

      // 1. Leads first: a lead for the same campaign (or both with none) in both companies can't coexist
      //    under one company (unique companyId + campaignId), so the absorbed one is folded into the kept one.
      const primaryLeads = await tx.lead.findMany({ where: { companyId: primaryId }, select: { id: true, campaignId: true } });
      const mergedLeads = await tx.lead.findMany({ where: { companyId: mergedId } });
      for (const lead of mergedLeads) {
        const twin = primaryLeads.find((p) => p.campaignId === lead.campaignId);
        if (!twin) continue;
        const moved: Record<string, string[]> = {};
        for (const model of LEAD_CHILD_MODELS) {
          const d = delegate(tx, model);
          const ids = (await d.findMany({ where: { leadId: lead.id }, select: { id: true } })).map((r) => String(r.id));
          if (ids.length) {
            await d.updateMany({ where: { id: { in: ids } }, data: { leadId: twin.id } });
            moved[model] = ids;
          }
        }
        snapshot.foldedLeads.push({ lead: plain(lead) as Row, intoLeadId: twin.id, moved });
        await tx.lead.delete({ where: { id: lead.id } });
      }

      // 2. Everything else that points at the company moves across.
      for (const model of COMPANY_CHILD_MODELS) {
        const ids = await moveByCompanyId(tx, model, mergedId, primaryId);
        if (ids.length) snapshot.moved[model] = ids;
      }

      // 3. Provenance rows describing the company itself follow it (they reference it by id, not by a foreign key).
      //    Where the kept company already has the same field recorded, its own row wins and the other is kept in the record.
      const prov = await tx.fieldProvenance.findMany({ where: { entityType: "Company", entityId: mergedId } });
      for (const p of prov) {
        const clash = await tx.fieldProvenance.findFirst({ where: { entityType: "Company", entityId: primaryId, field: p.field }, select: { id: true } });
        if (clash) {
          snapshot.provenanceDropped.push(plain(p) as Row);
          await tx.fieldProvenance.delete({ where: { id: p.id } });
        } else {
          await tx.fieldProvenance.update({ where: { id: p.id }, data: { entityId: primaryId } });
          snapshot.provenanceMoved.push(p.id);
        }
      }

      // 4. Fill gaps on the kept company from the absorbed one (never overwriting anything).
      const fill: Record<string, unknown> = {};
      for (const f of FILLABLE) {
        const have = primary[f];
        const other = merged[f];
        if ((have === null || have === "") && other !== null && other !== "") fill[f] = other;
      }
      if (Object.keys(fill).length) {
        await tx.company.update({ where: { id: primaryId }, data: fill });
        snapshot.filled = plain(fill);
      }

      await tx.company.delete({ where: { id: mergedId } });
      const record = await tx.mergeRecord.create({
        data: { primaryCompanyId: primaryId, mergedCompanyId: mergedId, mergedCompanyName: merged.name, snapshot: snapshot as unknown as Prisma.InputJsonValue, mergedById: userId },
      });
      return { record, snapshot, primaryName: primary.name, mergedName: merged.name };
    },
    { timeout: 60_000 },
  );

  const count = Object.values(result.snapshot.moved).reduce((s, ids) => s + ids.length, 0) + result.snapshot.foldedLeads.length;
  await audit({
    actor: "USER",
    userId,
    action: "company.merge",
    entityType: "Company",
    entityId: primaryId,
    detail: { mergedCompanyId: mergedId, mergedName: result.mergedName, mergeRecordId: result.record.id, rowsMoved: count },
  });
  await logActivity({ companyId: primaryId, type: "NOTE", message: `Merged "${result.mergedName}" into this company (${count} records moved). It can be undone from the duplicates page.`, actorUserId: userId });
  return result.record;
}

/**
 * Reverses a merge: brings the absorbed company back exactly as it was and moves its records home.
 * Records created AFTER the merge stay with the kept company, since there is no way to know which they were.
 */
export async function undoMerge(mergeRecordId: string, userId: string | null) {
  const rec = await db.mergeRecord.findUnique({ where: { id: mergeRecordId } });
  if (!rec) throw new MergeError("That merge wasn't found.");
  if (rec.undoneAt) throw new MergeError("That merge has already been undone.");
  const snap = rec.snapshot as unknown as MergeSnapshot;

  await db.$transaction(
    async (tx) => {
      const primary = await tx.company.findUnique({ where: { id: rec.primaryCompanyId } });
      if (!primary) throw new MergeError("The company it was merged into no longer exists, so this can't be undone.");
      if (await tx.company.findUnique({ where: { id: rec.mergedCompanyId } })) throw new MergeError("A company with that id already exists again, so this can't be undone safely.");

      // 1. The company, as it was.
      await tx.company.create({ data: revive("Company", snap.company) as Prisma.CompanyUncheckedCreateInput });

      // 2. Things that moved by company id go home.
      for (const [model, ids] of Object.entries(snap.moved)) {
        await delegate(tx, model).updateMany({ where: { id: { in: ids } }, data: { companyId: rec.mergedCompanyId } });
      }

      // 3. Leads that were folded into another come back, with everything that had been moved off them.
      for (const f of snap.foldedLeads) {
        await tx.lead.create({ data: revive("Lead", f.lead) as Prisma.LeadUncheckedCreateInput });
        for (const [model, ids] of Object.entries(f.moved)) {
          await delegate(tx, model).updateMany({ where: { id: { in: ids } }, data: { leadId: String(f.lead.id) } });
        }
      }

      // 4. Provenance.
      if (snap.provenanceMoved.length) await tx.fieldProvenance.updateMany({ where: { id: { in: snap.provenanceMoved } }, data: { entityId: rec.mergedCompanyId } });
      for (const p of snap.provenanceDropped) await tx.fieldProvenance.create({ data: revive("FieldProvenance", p) as Prisma.FieldProvenanceUncheckedCreateInput });

      // 5. Values copied onto the kept company are removed again, unless someone has since changed them.
      const revert: Record<string, null> = {};
      for (const [field, value] of Object.entries(snap.filled)) if (primary[field as keyof typeof primary] === value) revert[field] = null;
      if (Object.keys(revert).length) await tx.company.update({ where: { id: rec.primaryCompanyId }, data: revert });

      await tx.mergeRecord.update({ where: { id: rec.id }, data: { undoneAt: new Date(), undoneById: userId } });
    },
    { timeout: 60_000 },
  );

  await audit({ actor: "USER", userId, action: "company.merge_undo", entityType: "Company", entityId: rec.primaryCompanyId, detail: { mergeRecordId: rec.id, restoredCompanyId: rec.mergedCompanyId } });
  await logActivity({ companyId: rec.primaryCompanyId, type: "NOTE", message: `Merge with "${rec.mergedCompanyName}" was undone.`, actorUserId: userId });
}

export function listMergeRecords(take = 50) {
  return db.mergeRecord.findMany({ orderBy: { mergedAt: "desc" }, take });
}
