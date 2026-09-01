import type { EmailProvider } from "./email-provider";
import { NotConfiguredEmailProvider } from "./email-provider";
import { SmtpProvider } from "./smtp-provider";
import { pickSendingAccount, hasAnyEmailAccounts } from "@/server/services/email-accounts";

export function getEmailProvider(): EmailProvider {
  const smtp = new SmtpProvider();
  if (smtp.isConfigured()) return smtp;
  return new NotConfiguredEmailProvider();
}

export class EmailAccountsExhaustedError extends Error {
  constructor() {
    super("Every configured inbox has reached its daily send limit — it will send once a limit resets.");
    this.name = "EmailAccountsExhaustedError";
  }
}

/**
 * Multi-inbox-aware send path: when at least one EmailAccount row
 * exists in the DB, those are authoritative (each with its own daily
 * limit) and the legacy single-mailbox env vars are ignored entirely.
 * When none exist, falls back to the single SMTP_* env-based account
 * exactly as before — zero regression for an install with no inboxes
 * added yet.
 */
export async function pickEmailProviderForSend(): Promise<{ provider: EmailProvider; accountId: string | null }> {
  if (await hasAnyEmailAccounts()) {
    const picked = await pickSendingAccount();
    if (!picked) throw new EmailAccountsExhaustedError();
    return { provider: picked.provider, accountId: picked.id };
  }
  return { provider: getEmailProvider(), accountId: null };
}
