import { describe, expect, it } from "vitest";
import { maskAccountForNonAdmin, toPublicAccount } from "./email-accounts";

const account = toPublicAccount({
  id: "a1", label: "Sales inbox", smtpHost: "smtp.real-provider.example", smtpPort: 587, smtpUser: "sales@real-company.example", smtpFrom: "Sales <sales@real-company.example>",
  imapHost: "imap.real-provider.example", imapUser: "sales@real-company.example", dailySendLimit: 50, sentToday: 3, usageDay: null, isDefault: true, isActive: true, createdAt: new Date("2026-03-01T00:00:00Z"),
});

describe("mailbox details for non-administrators", () => {
  it("masks the host, username and from address but keeps the label, limits and usage", () => {
    const m = maskAccountForNonAdmin(account);
    expect(JSON.stringify(m)).not.toMatch(/real-provider|real-company|sales@/);
    expect(m).toMatchObject({ id: "a1", label: "Sales inbox", smtpPort: 587, dailySendLimit: 50, isDefault: true, isActive: true });
  });
  it("leaves absent optional fields absent rather than inventing values", () => {
    const m = maskAccountForNonAdmin({ ...account, smtpFrom: null, imapHost: null, imapUser: null });
    expect(m.smtpFrom).toBeNull();
    expect(m.imapHost).toBeNull();
    expect(m.imapUser).toBeNull();
  });
  it("the public shape never carries a password in the first place", () => {
    expect(Object.keys(account).some((k) => /password|pass|secret|enc/i.test(k))).toBe(false);
  });
});
