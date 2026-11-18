import { afterAll, beforeEach, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import { ingestLead } from "../lead-ingestion";
import { completeDiscovery } from "../discovery-runner";
import { enrichLead, type EnrichDeps } from "./enrich-lead";
import type { SafeFetchResult } from "@/server/security/safe-fetch";

const page = (url: string, text: string | null, extra: Partial<SafeFetchResult> = {}): SafeFetchResult => ({
  ok: text !== null, status: text !== null ? 200 : 500, finalUrl: url, contentType: "text/html", text,
  truncated: false, blockedByRobots: false, error: text === null ? "HTTP 500" : null, durationMs: 1, ...extra,
});

/** Fake site: a map of URL -> HTML. Records every URL requested. */
function fakeDeps(site: Record<string, string | null>, mx: "MX_FOUND" | "NO_MX" = "MX_FOUND") {
  const requested: string[] = [];
  const deps: EnrichDeps = {
    fetchPage: async (url) => {
      requested.push(url);
      const hit = Object.entries(site).find(([k]) => k === url || k + "/" === url || k === url + "/");
      return hit ? page(hit[0], hit[1]) : page(url, null);
    },
    checkEmail: async (email) => ({ status: mx, isRole: email.startsWith("info@") }),
  };
  return { deps, requested };
}

let seq = 0;
async function makeLead(opts: { website?: string; contact?: { name?: string; email?: string; phone?: string } } = {}) {
  const r = await ingestLead({
    company: { name: `Smile Dental ${++seq}`, website: opts.website },
    contact: opts.contact,
    sourceType: "MANUAL",
  });
  if (!r.leadId) throw new Error("test setup: lead not created");
  return r.leadId;
}

const contactsOf = async (leadId: string) => {
  const lead = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
  return db.contact.findMany({ where: { companyId: lead.companyId } });
};

describeDb("enrichment against real Postgres", () => {
  beforeEach(async () => {
    await resetDb();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it("creates a contact from the site, records VERIFIED provenance with the page URL, and checks the email", async () => {
    const leadId = await makeLead({ website: "https://smile.example" });
    const { deps } = fakeDeps({
      "https://smile.example": `<a href="/contact">Contact</a><a href="tel:+44 113 496 0000">call</a>`,
      "https://smile.example/contact": `<a href="mailto:info@smile.example">email us</a><a href="https://www.facebook.com/smiledental">fb</a>`,
    });

    const result = await enrichLead(leadId, deps);
    expect(result).toMatchObject({ status: "enriched", emailsAdded: 1, phonesAdded: 1, socialsAdded: 1, contactsCreated: 1 });

    const [c] = await contactsOf(leadId);
    expect(c).toMatchObject({
      name: "General Contact", email: "info@smile.example", phone: "+44 113 496 0000",
      facebookUrl: "https://www.facebook.com/smiledental", isRoleAccount: true, emailMxStatus: "MX_FOUND", isVerified: true,
    });
    expect(c.emailCheckedAt).not.toBeNull();

    const email = await db.fieldProvenance.findUniqueOrThrow({ where: { entityType_entityId_field: { entityType: "Contact", entityId: c.id, field: "email" } } });
    expect(email).toMatchObject({ status: "VERIFIED", method: "WEBSITE_SCRAPE", sourceUrl: "https://smile.example/contact" });
    const phone = await db.fieldProvenance.findUniqueOrThrow({ where: { entityType_entityId_field: { entityType: "Contact", entityId: c.id, field: "phone" } } });
    expect(phone.sourceUrl).toBe("https://smile.example");
  });

  it("fills a gap on an existing contact instead of creating a duplicate, and never overwrites existing values", async () => {
    const leadId = await makeLead({ website: "https://smile.example", contact: { name: "Dr Jo Bloggs", phone: "0113 000 111" } });
    const { deps } = fakeDeps({ "https://smile.example": `<a href="mailto:jo@smile.example">m</a><a href="tel:+44 999 999 9999">p</a>` });

    await enrichLead(leadId, deps);
    const contacts = await contactsOf(leadId);
    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatchObject({ name: "Dr Jo Bloggs", email: "jo@smile.example", phone: "0113 000 111" });
  });

  it("records 'looked, not found' (UNAVAILABLE) rather than leaving the field blank or inventing a value", async () => {
    const leadId = await makeLead({ website: "https://smile.example", contact: { name: "Dr Jo Bloggs" } });
    const { deps } = fakeDeps({ "https://smile.example": `<p>No contact details here</p>` });

    const result = await enrichLead(leadId, deps);
    expect(result.status).toBe("nothing_new");
    const [c] = await contactsOf(leadId);
    expect(c.email).toBeNull();
    const fact = await db.fieldProvenance.findUniqueOrThrow({ where: { entityType_entityId_field: { entityType: "Contact", entityId: c.id, field: "email" } } });
    expect(fact).toMatchObject({ status: "UNAVAILABLE", value: null });
  });

  it("reports honestly when there is no website, or the site can't be read, and changes nothing", async () => {
    const noSite = await makeLead();
    expect((await enrichLead(noSite, fakeDeps({}).deps)).status).toBe("no_website");

    const dead = await makeLead({ website: "https://down.example" });
    const r = await enrichLead(dead, fakeDeps({ "https://down.example": null }).deps);
    expect(r.status).toBe("unreachable");
    expect(await db.contact.count()).toBe(0);
  });

  it("is idempotent: a second run adds nothing", async () => {
    const leadId = await makeLead({ website: "https://smile.example" });
    const { deps } = fakeDeps({ "https://smile.example": `<a href="mailto:hello@smile.example">m</a>` });
    await enrichLead(leadId, deps);
    const again = await enrichLead(leadId, deps);
    expect(again.status).toBe("nothing_new");
    expect(await contactsOf(leadId)).toHaveLength(1);
  });

  it("only follows same-site contact pages, capped", async () => {
    const leadId = await makeLead({ website: "https://smile.example" });
    const links = ["contact", "about", "team", "people", "staff"].map((p) => `<a href="/${p}">${p}</a>`).join("") + `<a href="https://evil.example/contact">x</a>`;
    const { deps, requested } = fakeDeps({ "https://smile.example": links });
    await enrichLead(leadId, deps);
    expect(requested.length).toBeLessThanOrEqual(4); // homepage + at most 3 pages
    expect(requested.some((u) => u.includes("evil.example"))).toBe(false);
  });

  it("an unreachable mail domain is recorded as such, not as a valid address", async () => {
    const leadId = await makeLead({ website: "https://smile.example" });
    const { deps } = fakeDeps({ "https://smile.example": `<a href="mailto:a@smile.example">m</a>` }, "NO_MX");
    await enrichLead(leadId, deps);
    expect((await contactsOf(leadId))[0].emailMxStatus).toBe("NO_MX");
  });
});

describeDb("discovery completion against real Postgres", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("imports a website-only OSM lead with its OSM source link on the provider phone, and reports statistics", async () => {
    const jobId = "campaign_test_1";
    await db.discoveryJob.create({ data: { externalJobId: jobId, status: "RUNNING", target: {} } });

    const result = await completeDiscovery(jobId, null, {
      provider: "openstreetmap",
      notes: [],
      candidates: [
        { companyName: "Smile Dental", website: null, phone: "+44 113 496 0000", sourceProvider: "openstreetmap", sourceRecordId: "https://www.openstreetmap.org/node/1" },
        { companyName: "Nothing To Go On" }, // no website, phone or email: not reachable or researchable
      ],
    });
    expect(result).toMatchObject({ imported: 1, filtered: 1 });

    const job = await db.discoveryJob.findUniqueOrThrow({ where: { externalJobId: jobId } });
    expect(job).toMatchObject({ status: "COMPLETED", sourceProvider: "openstreetmap" });
    expect(job.statistics).toMatchObject({ provider: "openstreetmap", found: 2, imported: 1, filtered: 1 });

    const contact = await db.contact.findFirstOrThrow();
    const fact = await db.fieldProvenance.findUniqueOrThrow({ where: { entityType_entityId_field: { entityType: "Contact", entityId: contact.id, field: "phone" } } });
    expect(fact).toMatchObject({ status: "UNVERIFIED", method: "PROVIDER_DATA", sourceUrl: "https://www.openstreetmap.org/node/1" });
  });

  it("keeps a website-only lead so enrichment can look for contacts", async () => {
    const jobId = "campaign_test_2";
    await db.discoveryJob.create({ data: { externalJobId: jobId, status: "RUNNING", target: {} } });
    // website unreachable in tests (scraper fails safely), lead must still be kept
    const result = await completeDiscovery(jobId, null, {
      provider: "openstreetmap", notes: [],
      candidates: [{ companyName: "Site Only Ltd", website: "https://site-only.invalid", sourceProvider: "openstreetmap" }],
    });
    expect(result.imported).toBe(1);
    expect(await db.lead.count()).toBe(1);
  });
});
