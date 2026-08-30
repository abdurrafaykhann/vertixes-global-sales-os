import type { EmailInboxProvider } from "./email-inbox-provider";
import { NotConfiguredEmailInboxProvider } from "./email-inbox-provider";
import { ImapInboxProvider } from "./imap-inbox-provider";

export function getEmailInboxProvider(): EmailInboxProvider {
  const imap = new ImapInboxProvider();
  if (imap.isConfigured()) return imap;
  return new NotConfiguredEmailInboxProvider();
}
