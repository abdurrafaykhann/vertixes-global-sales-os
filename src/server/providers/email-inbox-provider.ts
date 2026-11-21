/**
 * Reads real inbound mail from a mailbox, never simulated, and never modifies it.
 *
 * Mail is fetched by UID against a cursor the caller keeps, NOT by the \Seen flag: the mailbox may be a
 * person's real inbox, so mail they have already read (or will read before we poll) must still be seen by
 * us, and we must never mark anything as read, move or delete anything.
 */

/** Where the caller is in this mailbox. `uidValidity` null means "never synced". */
export interface InboxCursor {
  uidValidity: string | null;
  lastUid: number;
}

export interface RawInboundMail {
  uid: number;
  /** The raw RFC 822 source (possibly truncated for very large messages). */
  source: Buffer;
}

export interface InboxFetchResult {
  /** The mailbox's current UIDVALIDITY. If it differs from the cursor's, UIDs were renumbered. */
  uidValidity: string;
  /** True when the cursor's UIDVALIDITY no longer matched and the fetch started over. */
  reset: boolean;
  /** Oldest first. The caller advances its cursor to the highest uid here once the batch is safely stored. */
  mails: RawInboundMail[];
}

export interface EmailInboxProvider {
  readonly name: string;
  isConfigured(): boolean;
  fetchNew(cursor: InboxCursor): Promise<InboxFetchResult>;
}

/** A mailbox to poll, keyed so its cursor and its stored mail stay separate from every other mailbox. */
export interface InboxSource {
  /** EmailAccount.id, or "env" for the single mailbox configured through environment variables. */
  accountKey: string;
  provider: EmailInboxProvider;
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
  async fetchNew(): Promise<InboxFetchResult> {
    throw new EmailInboxProviderNotConfiguredError();
  }
}
