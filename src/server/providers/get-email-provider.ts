import type { EmailProvider } from "./email-provider";
import { NotConfiguredEmailProvider } from "./email-provider";
import { SmtpProvider } from "./smtp-provider";

export function getEmailProvider(): EmailProvider {
  const smtp = new SmtpProvider();
  if (smtp.isConfigured()) return smtp;
  return new NotConfiguredEmailProvider();
}
