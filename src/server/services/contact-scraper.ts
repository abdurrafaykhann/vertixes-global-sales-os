import * as cheerio from "cheerio";
import { CRAWLER_USER_AGENT, fetchPublicPage } from "@/server/security/safe-fetch";

/**
 * Extracts a real, on-page email/phone from a company's own website —
 * a `mailto:`/`tel:` link literally present in the fetched HTML, never
 * inferred or fabricated. Used as a fallback when a discovery provider
 * (e.g. OpenStreetMap) didn't already supply contact info. Best-effort:
 * any fetch/parse failure returns nulls rather than throwing, so one
 * unreachable site never blocks the rest of a discovery batch.
 */

const USER_AGENT = CRAWLER_USER_AGENT;
const FETCH_TIMEOUT_MS = 6000;

export interface ScrapedContact {
  email: string | null;
  phone: string | null;
  /** The page the values were read from, or null when no page could be fetched. */
  sourceUrl: string | null;
  /** True when a page was successfully fetched and searched (so a miss means "not found", not "unreachable"). */
  searched: boolean;
}

function normalizeUrl(website: string): string {
  return /^https?:\/\//i.test(website) ? website : `https://${website}`;
}

export async function scrapeContactInfo(website: string): Promise<ScrapedContact> {
  try {
    // SSRF-safe + robots.txt-aware (audit F-04): the URL comes from lead data.
    const res = await fetchPublicPage(normalizeUrl(website), {
      userAgent: USER_AGENT,
      timeoutMs: FETCH_TIMEOUT_MS,
    });
    if (!res.ok || res.text === null) return { email: null, phone: null, sourceUrl: null, searched: false };

    const $ = cheerio.load(res.text);

    let email: string | null = null;
    let phone: string | null = null;

    $('a[href^="mailto:"]').each((_, el) => {
      if (email) return;
      const href = $(el).attr("href") ?? "";
      const addr = decodeURIComponent(href.replace(/^mailto:/i, "").split("?")[0]).trim();
      if (addr && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) email = addr.toLowerCase();
    });

    $('a[href^="tel:"]').each((_, el) => {
      if (phone) return;
      const href = $(el).attr("href") ?? "";
      const number = decodeURIComponent(href.replace(/^tel:/i, "")).trim();
      if (number) phone = number;
    });

    return { email, phone, sourceUrl: res.finalUrl, searched: true };
  } catch {
    return { email: null, phone: null, sourceUrl: null, searched: false };
  }
}
