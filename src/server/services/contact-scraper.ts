import * as cheerio from "cheerio";

/**
 * Extracts a real, on-page email/phone from a company's own website —
 * a `mailto:`/`tel:` link literally present in the fetched HTML, never
 * inferred or fabricated. Used as a fallback when a discovery provider
 * (e.g. OpenStreetMap) didn't already supply contact info. Best-effort:
 * any fetch/parse failure returns nulls rather than throwing, so one
 * unreachable site never blocks the rest of a discovery batch.
 */

const USER_AGENT = "VertixesGlobalResearchBot/1.0 (+internal lead research)";
const FETCH_TIMEOUT_MS = 6000;

export interface ScrapedContact {
  email: string | null;
  phone: string | null;
}

function normalizeUrl(website: string): string {
  return /^https?:\/\//i.test(website) ? website : `https://${website}`;
}

export async function scrapeContactInfo(website: string): Promise<ScrapedContact> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(normalizeUrl(website), {
      headers: { "User-Agent": USER_AGENT },
      signal: controller.signal,
      redirect: "follow",
    });
    if (!res.ok) return { email: null, phone: null };

    const html = await res.text();
    const $ = cheerio.load(html);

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

    return { email, phone };
  } catch {
    return { email: null, phone: null };
  } finally {
    clearTimeout(timeout);
  }
}
