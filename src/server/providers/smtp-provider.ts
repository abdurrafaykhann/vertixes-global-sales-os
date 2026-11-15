import nodemailer from "nodemailer";
import type { EmailMessage, EmailProvider, EmailSendResult } from "./email-provider";
import { EmailProviderNotConfiguredError } from "./email-provider";

export interface SmtpConfig {
  host: string;
  port?: number;
  user: string;
  password: string;
  from?: string;
}

/**
 * Free — sends via any standard SMTP mailbox you already have (Gmail
 * app password, a self-hosted mail server, Mailpit/MailHog for local
 * dev). No third-party sending service required. See
 * docs/cost-and-providers.md for the free-first rationale.
 *
 * Accepts an explicit config (a real, decrypted EmailAccount row) or
 * falls back to the single SMTP_* env vars when none is given — the
 * legacy single-mailbox path, unchanged for an install with no
 * EmailAccount rows added yet.
 */
export class SmtpProvider implements EmailProvider {
  readonly name = "smtp";

  constructor(private readonly config?: SmtpConfig) {}

  private get host() {
    return this.config?.host ?? process.env.SMTP_HOST;
  }
  private get user() {
    return this.config?.user ?? process.env.SMTP_USER;
  }
  private get password() {
    return this.config?.password ?? process.env.SMTP_PASSWORD;
  }
  private get port() {
    return this.config?.port ?? (Number(process.env.SMTP_PORT) || 587);
  }
  private get from() {
    return this.config?.from || this.user;
  }

  isConfigured(): boolean {
    return Boolean(this.host && this.user && this.password);
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (!this.isConfigured()) throw new EmailProviderNotConfiguredError();

    const transporter = nodemailer.createTransport({
      host: this.host,
      port: this.port,
      secure: this.port === 465,
      auth: { user: this.user, pass: this.password },
    });

    const info = await transporter.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.body,
      headers: message.headers,
    });

    return { messageId: info.messageId };
  }
}
