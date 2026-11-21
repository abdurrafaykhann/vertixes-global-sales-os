import type { EmailInboxProvider, InboxSource } from "./email-inbox-provider";
import { NotConfiguredEmailInboxProvider } from "./email-inbox-provider";
import { ImapInboxProvider } from "./imap-inbox-provider";
import { getActiveInboxSources, hasAnyEmailAccounts } from "@/server/services/email-accounts";

export function getEmailInboxProvider(): EmailInboxProvider {
  const imap = new ImapInboxProvider();
  if (imap.isConfigured()) return imap;
  return new NotConfiguredEmailInboxProvider();
}

/**
 * Multi-inbox-aware: when EmailAccount rows exist, every active one's inbox is polled (a reply can land
 * in any configured inbox), each under its own key so cursors and stored mail never mix. Falls back to
 * the single legacy IMAP/SMTP env-based mailbox, keyed "env", when no accounts have been added.
 */
export async function getAllInboxSources(): Promise<InboxSource[]> {
  if (await hasAnyEmailAccounts()) return getActiveInboxSources();
  const legacy = getEmailInboxProvider();
  return legacy.isConfigured() ? [{ accountKey: "env", provider: legacy }] : [];
}
