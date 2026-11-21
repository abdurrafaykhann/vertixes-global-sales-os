import { ImapFlow } from "imapflow";
import type { EmailInboxProvider, InboxCursor, InboxFetchResult, RawInboundMail } from "./email-inbox-provider";
import { EmailInboxProviderNotConfiguredError } from "./email-inbox-provider";

/** How far back the very first sync looks. */
export const INBOX_LOOKBACK_DAYS = 30;
/** Most messages taken per poll; the rest follow on the next poll because the cursor only advances to what was taken. */
export const INBOX_MAX_MESSAGES_PER_POLL = 200;
/** A message larger than this is fetched truncated (headers and the start of the body are what we need). */
export const INBOX_MAX_SOURCE_BYTES = 1_000_000;

export interface ImapConfig {
  host: string;
  port?: number;
  user: string;
  password: string;
}

/**
 * The only parts of an IMAP client this provider is allowed to use. Everything here is read-only: there is
 * deliberately no way to set flags, move, copy, expunge or delete, so the provider cannot alter a mailbox.
 * (Tests pass a fake that throws on anything else.)
 */
export interface ImapClientLike {
  connect(): Promise<unknown>;
  getMailboxLock(path: string): Promise<{ release(): void }>;
  readonly mailbox: { uidValidity?: bigint | number } | boolean;
  search(query: Record<string, unknown>, options?: { uid?: boolean }): Promise<number[] | false>;
  fetch(range: string, query: Record<string, unknown>, options?: { uid?: boolean }): AsyncIterable<{ uid: number; source?: Buffer }>;
  logout(): Promise<unknown>;
}

function realClient(config: { host: string; port: number; user: string; password: string }): ImapClientLike {
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.port === 993,
    auth: { user: config.user, pass: config.password },
    logger: false,
  });
  // An unhandled 'error' event would crash the process; the failure surfaces from connect()/fetch() anyway.
  client.on("error", () => {});
  return client as unknown as ImapClientLike;
}

/**
 * Free: reads real mail over IMAP from any standard mailbox. Falls back to SMTP_* env vars when IMAP_*
 * aren't set separately, since the same mailbox usually sends and receives.
 *
 * Reading never changes the mailbox: ImapFlow fetches with BODY.PEEK (which does not set \Seen), and the
 * client surface this class can reach has no write operations at all. Mail is selected by UID against the
 * caller's cursor, so a message is never missed because someone already opened it.
 */
export class ImapInboxProvider implements EmailInboxProvider {
  readonly name = "imap";

  constructor(
    private readonly config?: ImapConfig,
    private readonly makeClient: (c: { host: string; port: number; user: string; password: string }) => ImapClientLike = realClient,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private get host() {
    return this.config?.host ?? process.env.IMAP_HOST ?? process.env.SMTP_HOST;
  }
  private get user() {
    return this.config?.user ?? process.env.IMAP_USER ?? process.env.SMTP_USER;
  }
  private get password() {
    return this.config?.password ?? process.env.IMAP_PASSWORD ?? process.env.SMTP_PASSWORD;
  }
  private get port() {
    return this.config?.port ?? (Number(process.env.IMAP_PORT) || 993);
  }

  isConfigured(): boolean {
    return Boolean(this.host && this.user && this.password);
  }

  async fetchNew(cursor: InboxCursor): Promise<InboxFetchResult> {
    if (!this.isConfigured()) throw new EmailInboxProviderNotConfiguredError();

    const client = this.makeClient({ host: this.host!, port: this.port, user: this.user!, password: this.password! });
    await client.connect();
    try {
      const lock = await client.getMailboxLock("INBOX");
      try {
        const box = typeof client.mailbox === "object" ? client.mailbox : null;
        const uidValidity = String(box?.uidValidity ?? "0");
        // UIDs are only meaningful within one UIDVALIDITY. If it changed, the server renumbered the mailbox
        // and our cursor points at nothing: start over rather than skip mail or trust stale numbers.
        const reset = cursor.uidValidity !== null && cursor.uidValidity !== uidValidity;
        const lastUid = reset ? 0 : cursor.lastUid;

        let uids: number[];
        if (lastUid > 0) {
          // "N:*" always includes the newest message even when it is older than N, so filter explicitly.
          const found = await client.search({ uid: `${lastUid + 1}:*` }, { uid: true });
          uids = (found || []).filter((u) => u > lastUid).sort((a, b) => a - b).slice(0, INBOX_MAX_MESSAGES_PER_POLL);
        } else {
          const since = new Date(this.now().getTime() - INBOX_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
          const found = await client.search({ since }, { uid: true });
          uids = (found || []).sort((a, b) => a - b).slice(-INBOX_MAX_MESSAGES_PER_POLL);
        }

        const mails: RawInboundMail[] = [];
        if (uids.length > 0) {
          // Seen or unseen makes no difference: we want every message past the cursor.
          for await (const msg of client.fetch(uids.join(","), { uid: true, source: { maxLength: INBOX_MAX_SOURCE_BYTES } }, { uid: true })) {
            if (msg.source) mails.push({ uid: msg.uid, source: msg.source });
          }
          mails.sort((a, b) => a.uid - b.uid);
        }
        return { uidValidity, reset, mails };
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => {});
    }
  }
}
