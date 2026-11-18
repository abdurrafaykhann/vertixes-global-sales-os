import { describe, expect, it } from "vitest";
import { chooseContactPages, cleanEmail, decodeCfEmail, extractFromHtml } from "./extract";
import { checkEmail, emailDomain, isRoleAccount, type MxResolver } from "./email-check";
import { computeCompleteness } from "./completeness";

// Build a Cloudflare-obfuscated email the same way their script does (XOR with a key byte).
function cfEncode(email: string, key = 0x2a): string {
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return hex(key) + [...email].map((c) => hex(c.charCodeAt(0) ^ key)).join("");
}

describe("extractFromHtml", () => {
  it("reads mailto and tel links, lowercases, de-duplicates", () => {
    const f = extractFromHtml(`<a href="mailto:Info@Acme.com?subject=Hi">x</a><a href="mailto:info@acme.com">y</a><a href="tel:+44 20 7946 0000">call</a>`);
    expect(f.emails).toEqual(["info@acme.com"]);
    expect(f.phones).toEqual(["+44 20 7946 0000"]);
  });

  it("decodes Cloudflare-protected emails", () => {
    expect(decodeCfEmail(cfEncode("owner@acme.co.uk"))).toBe("owner@acme.co.uk");
    const f = extractFromHtml(`<a class="__cf_email__" data-cfemail="${cfEncode("owner@acme.co.uk")}">[email protected]</a>`);
    expect(f.emails).toContain("owner@acme.co.uk");
  });

  it("finds emails in visible text but ignores scripts and image-like strings", () => {
    const f = extractFromHtml(`<body><p>Write to sales@acme.com today</p><img src="logo@2x.png"><script>var a="hidden@acme.com"</script></body>`);
    expect(f.emails).toEqual(["sales@acme.com"]);
  });

  it("never glues neighbouring elements into a made-up address", () => {
    const f = extractFromHtml(`<p>contact us at<br><a href="/x">dataprotection@acme.com</a></p><div>Email</div><span>sales@acme.com</span>`);
    expect(f.emails).toEqual(["dataprotection@acme.com", "sales@acme.com"]);
  });

  it("reads JSON-LD telephone, email and sameAs", () => {
    const ld = JSON.stringify({
      "@type": "LocalBusiness",
      telephone: "+1 555 010 9999",
      email: "mailto:hello@shop.com",
      sameAs: ["https://www.facebook.com/shop", "https://www.instagram.com/shop/", "https://linkedin.com/company/shop"],
    });
    const f = extractFromHtml(`<script type="application/ld+json">${ld}</script>`);
    expect(f.phones).toEqual(["+1 555 010 9999"]);
    expect(f.emails).toEqual(["hello@shop.com"]);
    expect(f.socials).toEqual({
      facebook: "https://www.facebook.com/shop",
      instagram: "https://www.instagram.com/shop",
      linkedin: "https://www.linkedin.com/company/shop",
    });
  });

  it("survives malformed JSON-LD and ignores share links", () => {
    const f = extractFromHtml(`<script type="application/ld+json">{oops</script><a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a>`);
    expect(f.emails).toEqual([]);
    expect(f.socials.facebook).toBeUndefined();
  });

  it("rejects implausible phone numbers", () => {
    expect(extractFromHtml(`<a href="tel:123">x</a>`).phones).toEqual([]);
  });

  it("cleanEmail rejects junk", () => {
    expect(cleanEmail("not an email")).toBeNull();
    expect(cleanEmail("a@b")).toBeNull();
  });
});

describe("chooseContactPages", () => {
  const html = `
    <a href="/contact-us">Contact</a><a href="/about">About us</a><a href="/blog/post">Blog</a>
    <a href="https://other.com/contact">elsewhere</a><a href="mailto:x@y.com">m</a><a href="/team#x">Team</a>
    <a href="/">Home</a>`;
  it("keeps same-host contact-like pages, best first, capped", () => {
    const pages = chooseContactPages(html, "https://www.acme.com/");
    expect(pages[0]).toBe("https://www.acme.com/contact-us");
    expect(pages).toContain("https://www.acme.com/about");
    expect(pages).toContain("https://www.acme.com/team");
    expect(pages.some((p) => p.includes("other.com") || p.includes("blog"))).toBe(false);
    expect(chooseContactPages(html, "https://www.acme.com/", 1)).toHaveLength(1);
  });
});

describe("email checks", () => {
  const resolver = (mx: string[] | Error, a: string[] | Error = new Error("x")): MxResolver => ({
    resolveMx: async () => { if (mx instanceof Error) throw mx; return mx.map((exchange) => ({ exchange })); },
    resolveAddress: async () => { if (a instanceof Error) throw a; return a; },
  });
  const coded = (code: string) => Object.assign(new Error(code), { code });

  it("recognises role accounts and parses domains", () => {
    expect(isRoleAccount("Info@acme.com")).toBe(true);
    expect(isRoleAccount("jane@acme.com")).toBe(false);
    expect(emailDomain("a@Sub.Acme.com")).toBe("sub.acme.com");
    expect(emailDomain("nope")).toBeNull();
  });
  it("MX found", async () => {
    expect(await checkEmail("a@acme.com", resolver(["mx.acme.com"]))).toEqual({ status: "MX_FOUND", isRole: false });
  });
  it("falls back to an address record", async () => {
    expect((await checkEmail("a@acme.com", resolver(coded("ENODATA"), ["1.2.3.4"]))).status).toBe("MX_FOUND");
  });
  it("definite absence is NO_MX", async () => {
    expect((await checkEmail("a@gone.example", resolver(coded("ENOTFOUND"), coded("ENOTFOUND")))).status).toBe("NO_MX");
  });
  it("a transient failure stays UNCHECKED, never a verdict", async () => {
    expect((await checkEmail("a@acme.com", resolver(coded("ETIMEOUT")))).status).toBe("UNCHECKED");
  });
  it("retries once after a transient failure", async () => {
    let calls = 0;
    const flaky: MxResolver = {
      resolveMx: async () => { if (calls++ === 0) throw coded("ETIMEOUT"); return [{ exchange: "mx.acme.com" }]; },
      resolveAddress: async () => { throw coded("ETIMEOUT"); },
    };
    expect((await checkEmail("a@acme.com", flaky)).status).toBe("MX_FOUND");
  });
  it("bad syntax", async () => {
    expect((await checkEmail("bad", resolver([]))).status).toBe("INVALID_SYNTAX");
  });
});

describe("computeCompleteness", () => {
  it("scores by named, present fields and lists what's missing", () => {
    const c = computeCompleteness({ website: "https://a.com", industry: "dentist", location: "Leeds", contacts: [{ name: "General Contact", phone: "1" }] });
    expect(c.score).toBe(20 + 15 + 5 + 5);
    expect(c.missing).toEqual(["Email address", "Named contact person", "LinkedIn", "Description"]);
  });
  it("is 100 when everything is present", () => {
    expect(computeCompleteness({ website: "w", industry: "i", location: "l", description: "d", contacts: [{ name: "Jo", email: "j@a.com", phone: "1", linkedinUrl: "u" }] }).score).toBe(100);
  });
  it("is 0 for an empty lead", () => {
    expect(computeCompleteness({ contacts: [] }).score).toBe(0);
  });
});
