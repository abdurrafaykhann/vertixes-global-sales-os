import nodemailer from "nodemailer";
import type { EmailMessage, EmailProvider, EmailSendResult } from "./email-provider";
import { EmailProviderNotConfiguredError } from "./email-provider";

/**
 * Free — sends via any standard SMTP mailbox you already have (Gmail
 * app password, a self-hosted mail server, Mailpit/MailHog for local
 * dev). No third-party sending service required. See
 * docs/cost-and-providers.md for the free-first rationale.
 */
export class SmtpProvider implements EmailProvider {
  readonly name = "smtp";

  private get host() {
    return process.env.SMTP_HOST;
  }
  private get user() {
    return process.env.SMTP_USER;
  }
  private get password() {
    return process.env.SMTP_PASSWORD;
  }
  private get port() {
    return Number(process.env.SMTP_PORT) || 587;
  }
  private get from() {
    return process.env.SMTP_FROM || this.user;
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
    });

    return { messageId: info.messageId };
  }
}
