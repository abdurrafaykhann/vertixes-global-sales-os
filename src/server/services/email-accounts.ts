import { db } from "@/server/db";
import { encryptSecret, decryptSecret } from "./crypto";
import { SmtpProvider, type SmtpConfig } from "@/server/providers/smtp-provider";
import { ImapInboxProvider, type ImapConfig } from "@/server/providers/imap-inbox-provider";
import type { InboxSource } from "@/server/providers/email-inbox-provider";

function currentDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface EmailAccountInput {
  label: string;
  smtpHost: string;
  smtpPort?: number;
  smtpUser: string;
  smtpPassword?: string; // omitted on update = keep existing
  smtpFrom?: string;
  imapHost?: string;
  imapUser?: string;
  imapPassword?: string;
  dailySendLimit?: number;
  isDefault?: boolean;
  isActive?: boolean;
}

/** Never returns a decrypted password — only whether one is on file. */
export function toPublicAccount(account: {
  id: string;
  label: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpFrom: string | null;
  imapHost: string | null;
  imapUser: string | null;
  dailySendLimit: number;
  sentToday: number;
  usageDay: string | null;
  isDefault: boolean;
  isActive: boolean;
  createdAt: Date;
}) {
  const sentToday = account.usageDay === currentDayKey() ? account.sentToday : 0;
  return {
    id: account.id,
    label: account.label,
    smtpHost: account.smtpHost,
    smtpPort: account.smtpPort,
    smtpUser: account.smtpUser,
    smtpFrom: account.smtpFrom,
    imapHost: account.imapHost,
    imapUser: account.imapUser,
    dailySendLimit: account.dailySendLimit,
    sentToday,
    remaining: Math.max(0, account.dailySendLimit - sentToday),
    isDefault: account.isDefault,
    isActive: account.isActive,
    createdAt: account.createdAt,
  };
}

/**
 * For anyone who is not an administrator (a Member, or a read-only visitor): the mailbox's host and username are
 * the real sending address, so they are masked. Label, limits and usage stay visible. Administrators see everything
 * except the password, which is never returned to anyone.
 */
export function maskAccountForNonAdmin<T extends ReturnType<typeof toPublicAccount>>(account: T): T {
  return {
    ...account,
    smtpHost: "hidden",
    smtpUser: "hidden",
    smtpFrom: account.smtpFrom ? "hidden" : null,
    imapHost: account.imapHost ? "hidden" : null,
    imapUser: account.imapUser ? "hidden" : null,
  };
}

export async function listEmailAccounts() {
  const accounts = await db.emailAccount.findMany({ orderBy: { createdAt: "asc" } });
  return accounts.map(toPublicAccount);
}

export async function createEmailAccount(input: EmailAccountInput) {
  if (!input.smtpPassword) throw new Error("An SMTP password is required to add an inbox.");

  if (input.isDefault) {
    await db.emailAccount.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
  }

  const account = await db.emailAccount.create({
    data: {
      label: input.label,
      smtpHost: input.smtpHost,
      smtpPort: input.smtpPort ?? 587,
      smtpUser: input.smtpUser,
      smtpPasswordEnc: encryptSecret(input.smtpPassword),
      smtpFrom: input.smtpFrom,
      imapHost: input.imapHost,
      imapUser: input.imapUser,
      imapPasswordEnc: input.imapPassword ? encryptSecret(input.imapPassword) : undefined,
      dailySendLimit: input.dailySendLimit ?? 50,
      isDefault: input.isDefault ?? false,
      isActive: input.isActive ?? true,
    },
  });
  return toPublicAccount(account);
}

export async function updateEmailAccount(id: string, input: Partial<EmailAccountInput>) {
  if (input.isDefault) {
    await db.emailAccount.updateMany({ where: { isDefault: true, id: { not: id } }, data: { isDefault: false } });
  }

  const account = await db.emailAccount.update({
    where: { id },
    data: {
      label: input.label,
      smtpHost: input.smtpHost,
      smtpPort: input.smtpPort,
      smtpUser: input.smtpUser,
      smtpPasswordEnc: input.smtpPassword ? encryptSecret(input.smtpPassword) : undefined,
      smtpFrom: input.smtpFrom,
      imapHost: input.imapHost,
      imapUser: input.imapUser,
      imapPasswordEnc: input.imapPassword ? encryptSecret(input.imapPassword) : undefined,
      dailySendLimit: input.dailySendLimit,
      isDefault: input.isDefault,
      isActive: input.isActive,
    },
  });
  return toPublicAccount(account);
}

export async function deleteEmailAccount(id: string) {
  await db.emailAccount.delete({ where: { id } });
}

/**
 * Picks the first active account (default first, then by creation
 * order) that still has remaining daily quota — resetting the counter
 * if it's a new day. Returns null when no DB-backed account exists (or
 * none has quota left), so the caller can fall back to the legacy
 * single env-based mailbox.
 */
export async function pickSendingAccount(): Promise<{ id: string; provider: SmtpProvider } | null> {
  const accounts = await db.emailAccount.findMany({
    where: { isActive: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  if (accounts.length === 0) return null;

  const day = currentDayKey();
  for (const account of accounts) {
    const sentToday = account.usageDay === day ? account.sentToday : 0;
    if (sentToday >= account.dailySendLimit) continue;

    const config: SmtpConfig = {
      host: account.smtpHost,
      port: account.smtpPort,
      user: account.smtpUser,
      password: decryptSecret(account.smtpPasswordEnc),
      from: account.smtpFrom ?? undefined,
    };
    return { id: account.id, provider: new SmtpProvider(config) };
  }

  return null; // every active account is at its daily limit
}

export async function hasAnyEmailAccounts(): Promise<boolean> {
  return (await db.emailAccount.count()) > 0;
}

export async function recordAccountSend(accountId: string): Promise<void> {
  const account = await db.emailAccount.findUnique({ where: { id: accountId } });
  if (!account) return;
  const day = currentDayKey();
  const sentToday = (account.usageDay === day ? account.sentToday : 0) + 1;
  await db.emailAccount.update({ where: { id: accountId }, data: { sentToday, usageDay: day } });
}

/** Every active account's real IMAP credentials, keyed by account id, for polling all configured inboxes. */
export async function getActiveInboxSources(): Promise<InboxSource[]> {
  const accounts = await db.emailAccount.findMany({ where: { isActive: true } });
  return accounts.map((account) => {
    const config: ImapConfig = {
      host: account.imapHost || account.smtpHost,
      user: account.imapUser || account.smtpUser,
      password: account.imapPasswordEnc ? decryptSecret(account.imapPasswordEnc) : decryptSecret(account.smtpPasswordEnc),
    };
    return { accountKey: account.id, provider: new ImapInboxProvider(config) };
  });
}
