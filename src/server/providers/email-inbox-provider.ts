export interface InboundEmail {
  externalMessageId: string;
  fromEmail: string;
  subject: string | null;
  body: string;
  receivedAt: Date;
}

/**
 * Reads real inbound replies from a mailbox — never simulated. Until a
 * real provider is configured, `NotConfiguredEmailInboxProvider` is
 * used and inbox checks report "not configured" rather than silently
 * finding nothing.
 */
export interface EmailInboxProvider {
  readonly name: string;
  isConfigured(): boolean;
  fetchUnseenMessages(): Promise<InboundEmail[]>;
}

export class EmailInboxProviderNotConfiguredError extends Error {
  constructor() {
    super(
      "No email inbox provider is configured. Set IMAP_HOST, IMAP_USER, and IMAP_PASSWORD (or reuse SMTP_* if the same mailbox sends and receives) to enable reply monitoring.",
    );
    this.name = "EmailInboxProviderNotConfiguredError";
  }
}

export class NotConfiguredEmailInboxProvider implements EmailInboxProvider {
  readonly name = "none";
  isConfigured() {
    return false;
  }
  async fetchUnseenMessages(): Promise<InboundEmail[]> {
    throw new EmailInboxProviderNotConfiguredError();
  }
}
