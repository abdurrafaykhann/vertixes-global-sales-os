import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import type { EmailInboxProvider, InboundEmail } from "./email-inbox-provider";
import { EmailInboxProviderNotConfiguredError } from "./email-inbox-provider";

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
        const uids = await client.search({ seen: false });
        if (uids && uids.length > 0) {
          for await (const msg of client.fetch(uids, { source: true, uid: true })) {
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
          // Mark processed messages seen so the next check doesn't re-read them.
          await client.messageFlagsAdd(uids, ["\\Seen"], { uid: true });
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
