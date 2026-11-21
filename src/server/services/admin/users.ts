import bcrypt from "bcryptjs";
import { db } from "@/server/db";
import { audit } from "@/server/services/audit";
import { isRole, type Role } from "@/server/rbac/policy";
import { AdminError } from "./guard";

export const MIN_PASSWORD_LENGTH = 12;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface UserRow {
  id: string;
  role: Role;
  disabledAt: Date | null;
}
export interface UserChange {
  role?: Role;
  disabled?: boolean;
  newPassword?: string;
}
export type Plan = { error: string; status?: 409 | 422 } | { error?: undefined; data: { role?: Role; disabledAt?: Date | null }; bumpSession: boolean };

/**
 * Every rule about changing a user, as a pure function so the whole rule set is tested. Two protections matter
 * most: you can't lock yourself out, and the last active administrator can never be demoted or deactivated
 * (otherwise nobody could ever manage users again).
 */
export function planUserChange(actorId: string, target: UserRow, change: UserChange, activeAdminCount: number, now: Date = new Date()): Plan {
  const roleChange = change.role !== undefined && change.role !== target.role;
  const disableChange = change.disabled !== undefined && change.disabled !== (target.disabledAt !== null);
  if (change.role !== undefined && !isRole(change.role)) return { error: "That isn't a valid role." };
  if (change.newPassword !== undefined && (change.newPassword.length < MIN_PASSWORD_LENGTH || change.newPassword.length > 200)) {
    return { error: `A password needs at least ${MIN_PASSWORD_LENGTH} characters.` };
  }
  if (!roleChange && !disableChange && change.newPassword === undefined) return { error: "Nothing to change." };
  if (target.id === actorId && (roleChange || change.disabled === true)) {
    return { error: "You can't change your own role or deactivate yourself. Ask another administrator.", status: 409 };
  }
  const isActiveAdmin = target.role === "ADMIN" && target.disabledAt === null;
  const losesAdmin = (roleChange && change.role !== "ADMIN") || change.disabled === true;
  if (isActiveAdmin && losesAdmin && activeAdminCount <= 1) {
    return { error: "This is the only active administrator. Make someone else an administrator first.", status: 409 };
  }
  return {
    data: {
      ...(roleChange ? { role: change.role } : {}),
      ...(disableChange ? { disabledAt: change.disabled ? now : null } : {}),
    },
    // Anything that changes what a person may do, or how they prove who they are, ends their existing sessions.
    bumpSession: roleChange || change.disabled === true || change.newPassword !== undefined,
  };
}

export async function listUsers() {
  return db.user.findMany({ select: { id: true, email: true, name: true, role: true, disabledAt: true, createdAt: true }, orderBy: [{ createdAt: "asc" }] });
}

export async function createUser(input: { email: string; name: string; role: Role; password: string }, actorId: string) {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!EMAIL.test(email)) throw new AdminError("Enter a valid email address.");
  if (name.length < 1 || name.length > 100) throw new AdminError("Enter a name (up to 100 characters).");
  if (!isRole(input.role)) throw new AdminError("Choose a role.");
  if (input.password.length < MIN_PASSWORD_LENGTH || input.password.length > 200) throw new AdminError(`A password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) throw new AdminError("Someone with that email already has an account.", 409);

  const user = await db.user.create({
    data: { email, name, role: input.role, passwordHash: await bcrypt.hash(input.password, 12) },
    select: { id: true, email: true, name: true, role: true, createdAt: true, disabledAt: true },
  });
  await audit({ actor: "USER", userId: actorId, action: "user.create", entityType: "User", entityId: user.id, detail: { role: user.role } });
  return user;
}

export async function updateUser(id: string, change: UserChange, actorId: string) {
  const passwordHash =
    change.newPassword !== undefined && change.newPassword.length >= MIN_PASSWORD_LENGTH && change.newPassword.length <= 200 ? await bcrypt.hash(change.newPassword, 12) : undefined;
  try {
    const result = await db.$transaction(
      async (tx) => {
        const target = await tx.user.findUnique({ where: { id }, select: { id: true, role: true, disabledAt: true } });
        if (!target) throw new AdminError("That user doesn't exist.", 404);
        const activeAdmins = await tx.user.count({ where: { role: "ADMIN", disabledAt: null } });
        const plan = planUserChange(actorId, { id: target.id, role: target.role as Role, disabledAt: target.disabledAt }, change, activeAdmins);
        if (plan.error !== undefined) throw new AdminError(plan.error, plan.status ?? 422);
        const updated = await tx.user.update({
          where: { id },
          data: { ...plan.data, ...(passwordHash ? { passwordHash } : {}), ...(plan.bumpSession ? { sessionVersion: { increment: 1 } } : {}) },
          select: { id: true, email: true, name: true, role: true, disabledAt: true, createdAt: true },
        });
        return { updated, before: { role: target.role, disabled: target.disabledAt !== null }, bumped: plan.bumpSession };
      },
      { isolationLevel: "Serializable" },
    );
    await audit({
      actor: "USER",
      userId: actorId,
      action: "user.update",
      entityType: "User",
      entityId: id,
      before: result.before,
      detail: { role: result.updated.role, disabled: result.updated.disabledAt !== null, passwordReset: change.newPassword !== undefined, sessionsEnded: result.bumped },
    });
    return result.updated;
  } catch (err) {
    if (err instanceof AdminError) throw err;
    if ((err as { code?: string }).code === "P2034") throw new AdminError("Another change happened at the same time. Please try again.", 409);
    throw err;
  }
}
