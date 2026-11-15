import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import type { EmailInboxProvider, InboundEmail } from "./email-inbox-provider";
import { EmailInboxProviderNotConfiguredError } from "./email-inbox-provider";

const INBOX_LOOKBACK_DAYS = 30;
const INBOX_MAX_MESSAGES_PER_POLL = 200;

export interface ImapConfig {
  host: string;
  port?: number;
  user: string;
  password: string;
}

/**
 * Free — reads real replies via IMAP from any standard mailbox (the
 * same one SMTP sends from, in most setups). Falls back to SMTP_* env
 * vars when IMAP_* aren't set separately, since it's usually the same
 * mailbox both sending and receiving.
 *
 * Accepts an explicit config (a real, decrypted EmailAccount row) or
 * falls back to the single legacy IMAP/SMTP env vars when none is
 * given — the legacy single-mailbox path.
 */
export class ImapInboxProvider implements EmailInboxProvider {
  readonly name = "imap";

  constructor(private readonly config?: ImapConfig) {}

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

  async fetchUnseenMessages(): Promise<InboundEmail[]> {
    if (!this.isConfigured()) throw new EmailInboxProviderNotConfiguredError();

    const client = new ImapFlow({
      host: this.host!,
      port: this.port,
      secure: this.port === 993,
      auth: { user: this.user!, pass: this.password! },
      logger: false,
    });

    const results: InboundEmail[] = [];

    await client.connect();
    try {
      const lock = await client.getMailboxLock("INBOX");
      try {
        // Audit F-02: this mailbox may be the owner's real inbox. We must NEVER change
        // flags on mail we don't own, so there is no "mark as seen" step. Re-reads are
        // harmless because processing is idempotent on Message.externalMessageId; the
        // window and cap below keep each poll bounded.
        const since = new Date(Date.now() - INBOX_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
        const found = await client.search({ seen: false, since }, { uid: true });
        const uids = found ? found.slice(-INBOX_MAX_MESSAGES_PER_POLL) : [];
        if (uids.length > 0) {
          for await (const msg of client.fetch(uids, { source: true, uid: true }, { uid: true })) {
            if (!msg.source) continue;
            const parsed = await simpleParser(msg.source);
            const fromEmail = parsed.from?.value?.[0]?.address;
            if (!fromEmail) continue; // can't attribute this reply to anyone — skip, don't guess

            results.push({
              externalMessageId: parsed.messageId ?? `imap-uid-${msg.uid}`,
              fromEmail: fromEmail.toLowerCase(),
              subject: parsed.subject ?? null,
              body: parsed.text ?? parsed.html?.toString() ?? "",
              receivedAt: parsed.date ?? new Date(),
            });
          }
        }
      } finally {
        lock.release();
      }
    } finally {
      await client.logout();
    }

    return results;
  }
}
