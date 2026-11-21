import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { audit } from "../audit";
import { logActivity } from "../activity";

/** Tasks (things to do, with an owner and a due date) and notes (what was said or learned), on a lead. */

export class CrmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CrmError";
  }
}

// ─────────────────────────────── notes ───────────────────────────────

export const MAX_NOTE_CHARS = 5000;

export async function addNote(leadId: string, body: string, userId: string | null) {
  const text = body.trim();
  if (!text) throw new CrmError("A note can't be empty.");
  if (text.length > MAX_NOTE_CHARS) throw new CrmError(`A note can be at most ${MAX_NOTE_CHARS} characters.`);
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, companyId: true } });
  if (!lead) throw new CrmError("Lead not found.");
  const note = await db.note.create({ data: { body: text, leadId, companyId: lead.companyId, authorId: userId } });
  await logActivity({ companyId: lead.companyId, leadId, type: "NOTE", message: "Note added.", actorUserId: userId });
  return note;
}

export async function deleteNote(id: string, userId: string | null) {
  await db.note.delete({ where: { id } });
  await audit({ actor: "USER", userId, action: "note.delete", entityType: "Note", entityId: id });
}

export function listNotes(leadId: string) {
  return db.note.findMany({ where: { leadId }, orderBy: { createdAt: "desc" }, include: { author: { select: { id: true, name: true } } } });
}

// ─────────────────────────────── tasks ───────────────────────────────

export interface TaskInput {
  title: string;
  notes?: string | null;
  dueAt?: Date | null;
  assigneeId?: string | null;
}

export async function addTask(leadId: string, input: TaskInput, userId: string | null) {
  const title = input.title.trim();
  if (!title) throw new CrmError("A task needs a title.");
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, companyId: true } });
  if (!lead) throw new CrmError("Lead not found.");
  const task = await db.task.create({
    data: { title, notes: input.notes?.trim() || null, dueAt: input.dueAt ?? null, leadId, companyId: lead.companyId, assigneeId: input.assigneeId ?? userId, createdById: userId },
  });
  await logActivity({ companyId: lead.companyId, leadId, type: "NOTE", message: `Task added: ${title}.`, actorUserId: userId });
  return task;
}

export async function setTaskDone(id: string, done: boolean, userId: string | null) {
  const task = await db.task.update({ where: { id }, data: { doneAt: done ? new Date() : null } });
  if (done && task.leadId) await logActivity({ companyId: task.companyId ?? undefined, leadId: task.leadId, type: "NOTE", message: `Task done: ${task.title}.`, actorUserId: userId });
  return task;
}

export async function reassignTask(id: string, assigneeId: string | null, userId: string | null) {
  const task = await db.task.update({ where: { id }, data: { assigneeId } });
  await audit({ actor: "USER", userId, action: "task.reassign", entityType: "Task", entityId: id, detail: { assigneeId } });
  return task;
}

export async function deleteTask(id: string, userId: string | null) {
  await db.task.delete({ where: { id } });
  await audit({ actor: "USER", userId, action: "task.delete", entityType: "Task", entityId: id });
}

export type TaskView = "mine" | "all" | "overdue" | "done";

/** Open work first: overdue, then by due date (undated last), then newest. */
export async function listTasks(view: TaskView, userId: string | null, now: Date = new Date()) {
  const where: Prisma.TaskWhereInput =
    view === "done" ? { doneAt: { not: null } }
    : view === "overdue" ? { doneAt: null, dueAt: { lt: now } }
    : view === "all" ? { doneAt: null }
    : { doneAt: null, assigneeId: userId };
  return db.task.findMany({
    where,
    orderBy: view === "done" ? [{ doneAt: "desc" }] : [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    take: 200,
    include: { lead: { select: { id: true, company: { select: { name: true } } } }, assignee: { select: { id: true, name: true } } },
  });
}

export function listTasksForLead(leadId: string) {
  return db.task.findMany({ where: { leadId }, orderBy: [{ doneAt: { sort: "asc", nulls: "first" } }, { dueAt: { sort: "asc", nulls: "last" } }], include: { assignee: { select: { id: true, name: true } } } });
}

/** A task is overdue when it is open and its due date has passed. */
export function isOverdue(t: { doneAt: Date | null; dueAt: Date | null }, now: Date = new Date()): boolean {
  return t.doneAt === null && t.dueAt !== null && t.dueAt.getTime() < now.getTime();
}

// ───────────────────────────── lead ownership ─────────────────────────────

export async function assignLeadOwner(leadId: string, ownerId: string | null, userId: string | null) {
  const lead = await db.lead.update({ where: { id: leadId }, data: { ownerId }, select: { id: true, companyId: true } });
  await audit({ actor: "USER", userId, action: "lead.assign_owner", entityType: "Lead", entityId: leadId, detail: { ownerId } });
  await logActivity({ companyId: lead.companyId, leadId, type: "NOTE", message: ownerId ? "Owner changed." : "Owner removed.", actorUserId: userId });
  return lead;
}

export async function bulkAssignOwner(leadIds: string[], ownerId: string | null, userId: string | null): Promise<number> {
  const res = await db.lead.updateMany({ where: { id: { in: leadIds } }, data: { ownerId } });
  await audit({ actor: "USER", userId, action: "lead.bulk_assign_owner", entityType: "Lead", entityId: "bulk", detail: { count: res.count, ownerId } });
  return res.count;
}
