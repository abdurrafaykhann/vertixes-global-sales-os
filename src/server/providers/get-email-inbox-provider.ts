import type { EmailInboxProvider } from "./email-inbox-provider";
import { NotConfiguredEmailInboxProvider } from "./email-inbox-provider";
import { ImapInboxProvider } from "./imap-inbox-provider";
import { getActiveInboxProviders, hasAnyEmailAccounts } from "@/server/services/email-accounts";

export function getEmailInboxProvider(): EmailInboxProvider {
  const imap = new ImapInboxProvider();
  if (imap.isConfigured()) return imap;
  return new NotConfiguredEmailInboxProvider();
}

/**
 * Multi-inbox-aware: when EmailAccount rows exist, every active one's
 * inbox is checked (not just a single mailbox) — a reply can land in
 * any configured inbox. Falls back to the single legacy IMAP/SMTP
 * env-based mailbox when no accounts have been added yet.
 */
export async function getAllInboxProviders(): Promise<EmailInboxProvider[]> {
  if (await hasAnyEmailAccounts()) {
    return getActiveInboxProviders();
  }
  const legacy = getEmailInboxProvider();
  return legacy.isConfigured() ? [legacy] : [];
}
