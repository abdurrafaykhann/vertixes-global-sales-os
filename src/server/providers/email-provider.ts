export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
  /** Extra RFC 5322 headers (e.g. List-Unsubscribe). Added by SendGate, not by callers. */
  headers?: Record<string, string>;
}

export interface EmailSendResult {
  messageId: string;
}

/**
 * Every actual send goes through this interface — business logic never
 * imports an SMTP/vendor SDK directly. Until a real provider is
 * configured, `NotConfiguredEmailProvider` is used and Outreach stays
 * clearly blocked at Approve rather than silently pretending to send.
 */
export interface EmailProvider {
  readonly name: string;
  isConfigured(): boolean;
  send(message: EmailMessage): Promise<EmailSendResult>;
}

export class EmailProviderNotConfiguredError extends Error {
  constructor() {
    super(
      "No email provider is configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASSWORD to enable sending — see docs/cost-and-providers.md.",
    );
    this.name = "EmailProviderNotConfiguredError";
  }
}

export class NotConfiguredEmailProvider implements EmailProvider {
  readonly name = "none";
  isConfigured() {
    return false;
  }
  async send(): Promise<EmailSendResult> {
    throw new EmailProviderNotConfiguredError();
  }
}
