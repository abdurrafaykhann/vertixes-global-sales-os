import * as cheerio from "cheerio";

/**
 * Pure extractors: given a page's HTML, return only what is literally on it. Nothing is guessed, built
 * from a name pattern, or inferred. Every value returned can be traced to this page.
 */

export interface PageFindings {
  emails: string[];
  phones: string[];
  socials: { linkedin?: string; facebook?: string; instagram?: string };
}

const EMAIL_RE = /^[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[a-z]{2,}$/i;
const EMAIL_IN_TEXT = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
const IMAGE_SUFFIX = /\.(png|jpe?g|gif|svg|webp|css|js)$/i;

export function cleanEmail(raw: string): string | null {
  let v = raw.trim().toLowerCase();
  try {
    v = decodeURIComponent(v);
  } catch {
    /* keep as is */
  }
  v = v.replace(/^mailto:/, "").split("?")[0].trim();
  if (!EMAIL_RE.test(v) || IMAGE_SUFFIX.test(v)) return null;
  return v;
}

/** Cloudflare's email protection stores the address as hex XORed with its first byte. */
export function decodeCfEmail(encoded: string): string | null {
  if (!/^[0-9a-f]{4,}$/i.test(encoded) || encoded.length % 2 !== 0) return null;
  const key = parseInt(encoded.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < encoded.length; i += 2) {
    out += String.fromCharCode(parseInt(encoded.slice(i, i + 2), 16) ^ key);
  }
  return cleanEmail(out);
}

function cleanPhone(raw: string): string | null {
  let v = raw.trim();
  try {
    v = decodeURIComponent(v);
  } catch {
    /* keep */
  }
  v = v.replace(/^tel:/i, "").trim();
  const digits = v.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return v;
}

function socialFrom(href: string, out: PageFindings["socials"]) {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return;
  }
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  const path = u.pathname.replace(/\/+$/, "");
  if (!path || path === "") return;
  if (host === "linkedin.com" && /^\/(company|in)\//.test(path)) out.linkedin ??= `https://www.linkedin.com${path}`;
  else if ((host === "facebook.com" || host === "fb.com") && !/^\/(sharer|share|plugins|dialog|tr)/.test(path))
    out.facebook ??= `https://www.facebook.com${path}`;
  else if (host === "instagram.com" && !/^\/(p|explore|accounts)\b/.test(path)) out.instagram ??= `https://www.instagram.com${path}`;
}

function walkJsonLd(node: unknown, f: PageFindings): void {
  if (Array.isArray(node)) return node.forEach((n) => walkJsonLd(n, f));
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  if (typeof o.email === "string") {
    const e = cleanEmail(o.email);
    if (e) f.emails.push(e);
  }
  if (typeof o.telephone === "string") {
    const p = cleanPhone(o.telephone);
    if (p) f.phones.push(p);
  }
  const sameAs = o.sameAs;
  const list = Array.isArray(sameAs) ? sameAs : typeof sameAs === "string" ? [sameAs] : [];
  for (const s of list) if (typeof s === "string") socialFrom(s, f.socials);
  for (const v of Object.values(o)) if (v && typeof v === "object") walkJsonLd(v, f);
}

function dedupe(values: string[], key: (v: string) => string = (v) => v): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const k = key(v);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(v);
    }
  }
  return out;
}

export function extractFromHtml(html: string): PageFindings {
  const $ = cheerio.load(html);
  const f: PageFindings = { emails: [], phones: [], socials: {} };

  // Most trustworthy first: explicit links and structured data, then visible text.
  $('a[href^="mailto:" i]').each((_, el) => {
    const e = cleanEmail($(el).attr("href") ?? "");
    if (e) f.emails.push(e);
  });
  $("[data-cfemail]").each((_, el) => {
    const e = decodeCfEmail($(el).attr("data-cfemail") ?? "");
    if (e) f.emails.push(e);
  });
  $('a[href^="tel:" i]').each((_, el) => {
    const p = cleanPhone($(el).attr("href") ?? "");
    if (p) f.phones.push(p);
  });
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      walkJsonLd(JSON.parse($(el).contents().text()), f);
    } catch {
      /* malformed JSON-LD is common; ignore */
    }
  });
  $("a[href]").each((_, el) => socialFrom($(el).attr("href") ?? "", f.socials));

  // Emails written as visible text (skip scripts/styles).
  // Replace every tag with a space first: .text() alone glues neighbouring elements together
  // ("contact us at<br><a>x@y.com</a>" would read "atx@y.com", an address that is not on the page).
  $("script, style, noscript").remove();
  const spaced = ($("body").html() ?? "").replace(/<[^>]*>/g, " ");
  const text = cheerio.load(`<p>${spaced}</p>`)("p").text();
  for (const m of text.match(EMAIL_IN_TEXT) ?? []) {
    const e = cleanEmail(m);
    if (e) f.emails.push(e);
  }

  f.emails = dedupe(f.emails);
  f.phones = dedupe(f.phones, (p) => p.replace(/\D/g, ""));
  return f;
}

const CONTACT_PATH = /(contact|about|team|people|staff|get-in-touch|reach|kontakt|impressum|connect)/i;

/** Same-host links likely to hold contact details. Capped; the homepage itself is not included. */
export function chooseContactPages(html: string, baseUrl: string, max = 4): string[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }
  const $ = cheerio.load(html);
  const scored: { url: string; score: number }[] = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    if (!href || /^(mailto:|tel:|javascript:|#)/i.test(href)) return;
    let u: URL;
    try {
      u = new URL(href, base);
    } catch {
      return;
    }
    if (!/^https?:$/.test(u.protocol)) return;
    if (u.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) return;
    u.hash = "";
    if (u.pathname === "/" || u.pathname === base.pathname) return;
    const label = `${u.pathname} ${$(el).text()}`;
    if (!CONTACT_PATH.test(label)) return;
    const score = /contact|get-in-touch|kontakt/i.test(label) ? 2 : 1;
    scored.push({ url: u.toString(), score });
  });
  scored.sort((a, b) => b.score - a.score);
  return dedupe(scored.map((s) => s.url)).slice(0, max);
}
