import { db } from "@/server/db";
import { normalizeEmail } from "@/lib/normalize";
import { CRAWLER_USER_AGENT, fetchPublicPage, type SafeFetchResult } from "@/server/security/safe-fetch";
import { logActivity } from "../activity";
import { recordFact, scrapedDescriptor, unavailableDescriptor } from "../provenance";
import { chooseContactPages, extractFromHtml, type PageFindings } from "./extract";
import { checkEmail, type EmailCheck } from "./email-check";
import { rescoreIfScored } from "../scoring/score-lead";

/**
 * Enrichment: look for real contact details on a lead's OWN website (homepage plus a few contact-like
 * pages), record each value with the page it was read from, and check emails for syntax / role-account /
 * MX. Nothing is guessed, no email pattern is constructed, no mailbox is probed. A value that wasn't found
 * is recorded as "looked for, not found", never filled in.
 */

export interface EnrichDeps {
  fetchPage: (url: string) => Promise<SafeFetchResult>;
  checkEmail: (email: string) => Promise<EmailCheck>;
}

const defaultDeps: EnrichDeps = {
  fetchPage: (url) => fetchPublicPage(url, { userAgent: CRAWLER_USER_AGENT, timeoutMs: 8000, maxBytes: 1_500_000 }),
  checkEmail: (email) => checkEmail(email),
};

export const MAX_EXTRA_PAGES = 3;
export const MAX_EMAILS_PER_LEAD = 3;

export type EnrichStatus = "enriched" | "nothing_new" | "no_website" | "unreachable" | "lead_not_found";

export interface EnrichResult {
  status: EnrichStatus;
  pagesChecked: string[];
  emailsAdded: number;
  phonesAdded: number;
  socialsAdded: number;
  contactsCreated: number;
  message: string;
}

const empty = (status: EnrichStatus, message: string, pagesChecked: string[] = []): EnrichResult => ({
  status, pagesChecked, emailsAdded: 0, phonesAdded: 0, socialsAdded: 0, contactsCreated: 0, message,
});

function withScheme(website: string): string {
  return /^https?:\/\//i.test(website) ? website : `https://${website}`;
}

interface Found<T> { value: T; url: string }

export async function enrichLead(leadId: string, deps: EnrichDeps = defaultDeps): Promise<EnrichResult> {
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    include: { company: { include: { contacts: true } } },
  });
  if (!lead) return empty("lead_not_found", "Lead not found.");
  const company = lead.company;
  if (!company.website) return empty("no_website", "This company has no website to look at, so there is nothing to enrich from.");

  // 1. Fetch the homepage, then a few contact-like pages on the same host.
  const home = await deps.fetchPage(withScheme(company.website));
  if (!home.ok || home.text === null) {
    const why = home.blockedByRobots
      ? home.error?.includes("unavailable")
        ? "its robots.txt could not be loaded, so it was skipped to be safe (try again shortly)"
        : "the site's robots.txt asks crawlers not to visit"
      : (home.error ?? `HTTP ${home.status ?? "error"}`);
    return empty("unreachable", `Could not read ${company.website}: ${why}.`);
  }
  const pages: { url: string; findings: PageFindings }[] = [{ url: home.finalUrl, findings: extractFromHtml(home.text) }];
  for (const url of chooseContactPages(home.text, home.finalUrl, MAX_EXTRA_PAGES)) {
    const r = await deps.fetchPage(url);
    if (r.ok && r.text !== null) pages.push({ url: r.finalUrl, findings: extractFromHtml(r.text) });
  }
  const pagesChecked = pages.map((p) => p.url);

  // 2. Merge, remembering the first page each value was seen on.
  const emails: Found<string>[] = [];
  const phones: Found<string>[] = [];
  const socials: Partial<Record<"linkedin" | "facebook" | "instagram", Found<string>>> = {};
  for (const { url, findings } of pages) {
    for (const e of findings.emails) if (!emails.some((x) => x.value === e)) emails.push({ value: e, url });
    for (const p of findings.phones) {
      if (!phones.some((x) => x.value.replace(/\D/g, "") === p.replace(/\D/g, ""))) phones.push({ value: p, url });
    }
    for (const k of ["linkedin", "facebook", "instagram"] as const) {
      const v = findings.socials[k];
      if (v && !socials[k]) socials[k] = { value: v, url };
    }
  }
  // Prefer addresses on the company's own domain; keep the rest only if there is nothing better.
  const host = new URL(home.finalUrl).hostname.replace(/^www\./, "");
  const own = emails.filter((e) => e.value.endsWith(`@${host}`) || e.value.split("@")[1]?.endsWith(`.${host}`));
  const chosenEmails = (own.length > 0 ? own : emails).slice(0, MAX_EMAILS_PER_LEAD);

  // 3. Attach to contacts: fill gaps on existing ones first, create "General Contact" only when needed.
  let contacts = [...company.contacts];
  let emailsAdded = 0, phonesAdded = 0, socialsAdded = 0, contactsCreated = 0;
  const touchedForCheck = new Set<string>();

  for (const e of chosenEmails) {
    const email = normalizeEmail(e.value);
    if (!email || contacts.some((c) => normalizeEmail(c.email) === email)) continue;
    const slot = contacts.find((c) => !c.email);
    let contactId: string;
    if (slot) {
      const updated = await db.contact.update({ where: { id: slot.id }, data: { email } });
      contacts = contacts.map((c) => (c.id === slot.id ? updated : c));
      contactId = slot.id;
    } else {
      const created = await db.contact.create({ data: { companyId: company.id, name: "General Contact", email } });
      contacts.push(created);
      contactsCreated++;
      contactId = created.id;
    }
    await recordFact({ entityType: "Contact", entityId: contactId, field: "email", value: email, ...scrapedDescriptor(e.url) });
    touchedForCheck.add(contactId);
    emailsAdded++;
  }

  // Phone: the first found number fills the first contact without one.
  const phone = phones[0];
  if (phone) {
    const slot = contacts.find((c) => !c.phone);
    if (slot) {
      await db.contact.update({ where: { id: slot.id }, data: { phone: phone.value } });
      await recordFact({ entityType: "Contact", entityId: slot.id, field: "phone", value: phone.value, ...scrapedDescriptor(phone.url) });
      slot.phone = phone.value;
      phonesAdded++;
    }
  } else if (contacts.length > 0 && contacts.some((c) => !c.phone)) {
    const slot = contacts.find((c) => !c.phone)!;
    await recordFact({ entityType: "Contact", entityId: slot.id, field: "phone", value: null, ...unavailableDescriptor(home.finalUrl, "Searched the homepage and contact pages for a phone number; none found.") });
  }

  // Social profiles go on the first contact that lacks that profile.
  const socialFields = { linkedin: "linkedinUrl", facebook: "facebookUrl", instagram: "instagramUrl" } as const;
  for (const k of ["linkedin", "facebook", "instagram"] as const) {
    const found = socials[k];
    const field = socialFields[k];
    if (!found) continue;
    if (contacts.some((c) => c[field])) continue;
    let target = contacts[0];
    if (!target) {
      target = await db.contact.create({ data: { companyId: company.id, name: "General Contact" } });
      contacts.push(target);
      contactsCreated++;
    }
    await db.contact.update({ where: { id: target.id }, data: { [field]: found.value } });
    target[field] = found.value;
    await recordFact({ entityType: "Contact", entityId: target.id, field, value: found.value, ...scrapedDescriptor(found.url) });
    socialsAdded++;
  }

  // "Looked and found no email" is recorded only against a contact that still has none.
  if (chosenEmails.length === 0) {
    const slot = contacts.find((c) => !c.email);
    if (slot) {
      await recordFact({ entityType: "Contact", entityId: slot.id, field: "email", value: null, ...unavailableDescriptor(home.finalUrl, `Searched ${pagesChecked.length} page(s) on the company's own website; no email address found.`) });
    }
  }

  // 4. Check every email we just added (and any existing one never checked).
  for (const c of contacts) if (c.email && c.emailMxStatus === "UNCHECKED") touchedForCheck.add(c.id);
  for (const id of touchedForCheck) {
    const c = contacts.find((x) => x.id === id);
    if (!c?.email) continue;
    const check = await deps.checkEmail(c.email);
    await db.contact.update({
      where: { id },
      data: { isRoleAccount: check.isRole, emailMxStatus: check.status, emailCheckedAt: check.status === "UNCHECKED" ? null : new Date() },
    });
  }

  // New facts can change an existing score (never creates one; see rescoreIfScored).
  await rescoreIfScored(leadId);

  const added = emailsAdded + phonesAdded + socialsAdded;
  const message =
    added === 0
      ? `Checked ${pagesChecked.length} page(s) on ${host}; nothing new found.`
      : `Checked ${pagesChecked.length} page(s) on ${host}: added ${emailsAdded} email(s), ${phonesAdded} phone(s), ${socialsAdded} social link(s).`;
  await logActivity({ companyId: company.id, leadId, type: "NOTE", message: `Enrichment — ${message}` });

  return {
    status: added === 0 ? "nothing_new" : "enriched",
    pagesChecked, emailsAdded, phonesAdded, socialsAdded, contactsCreated, message,
  };
}
