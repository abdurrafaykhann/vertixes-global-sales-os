import * as cheerio from "cheerio";
import { CRAWLER_USER_AGENT, fetchPublicPage } from "@/server/security/safe-fetch";

/**
 * Fetches and heuristically analyzes a public website. This is a real,
 * code-based analysis of actually-fetched HTML — not a simulated or
 * AI-hallucinated audit. It is deliberately honest about its own
 * limits: no headless browser (no real render/mobile-emulation check),
 * no Lighthouse (no real performance trace) — see `methodologyNote` on
 * every result. Free/self-hosted by construction: no external service.
 */

export interface FetchedPage {
  url: string;
  ok: boolean;
  status: number | null;
  httpsUsed: boolean;
  responseTimeMs: number | null;
  byteSize: number | null;
  html: string | null;
  error: string | null;
}

export interface WebsiteAnalysis {
  homepage: FetchedPage;
  additionalPages: FetchedPage[];
  signals: {
    title: string | null;
    metaDescription: string | null;
    hasViewportMeta: boolean;
    wordCount: number;
    imageCount: number;
    imagesWithAlt: number;
    internalLinkCount: number;
    hasContactForm: boolean;
    hasPhoneLink: boolean;
    hasEmailLink: boolean;
    hasPrivacyPolicyLink: boolean;
    trustKeywordHits: string[];
    detectedTechnologies: string[];
    likelyJsRendered: boolean;
  } | null;
  scores: {
    overallScore: number;
    designScore: number;
    uxScore: number;
    mobileScore: number;
    performanceScore: number;
    conversionScore: number;
    contentScore: number;
    trustScore: number;
    technicalScore: number;
  } | null;
  topProblems: string[];
  recommendedImprovements: string[];
  reasoning: string;
  methodologyNote: string;
}

const USER_AGENT = CRAWLER_USER_AGENT;
const FETCH_TIMEOUT_MS = 8000;
const TRUST_KEYWORDS = [
  "testimonial",
  "review",
  "certified",
  "guarantee",
  "privacy policy",
  "terms of service",
  "accredited",
  "award",
  "licensed",
];
const TECH_SIGNATURES: Record<string, string> = {
  "googletagmanager.com": "Google Tag Manager",
  "google-analytics.com": "Google Analytics",
  "gtag/js": "Google Analytics (gtag)",
  "cdn.shopify.com": "Shopify",
  "wp-content": "WordPress",
  "wp-includes": "WordPress",
  "squarespace.com": "Squarespace",
  "static.wixstatic.com": "Wix",
  "webflow.com": "Webflow",
  "cdn.calendly.com": "Calendly",
  "embed.tawk.to": "Tawk.to chat",
  "widget.intercom.io": "Intercom",
  "js.hs-scripts.com": "HubSpot",
  "cdn.mxpnl.com": "Mixpanel",
  "connect.facebook.net": "Facebook Pixel",
};

async function fetchPage(url: string): Promise<FetchedPage> {
  try {
    // SSRF-safe + robots.txt-aware (audit F-04): `url` is derived from lead data.
    const res = await fetchPublicPage(url, { userAgent: USER_AGENT, timeoutMs: FETCH_TIMEOUT_MS });
    return {
      url,
      ok: res.ok,
      status: res.status,
      httpsUsed: res.finalUrl.startsWith("https://"),
      responseTimeMs: res.status === null ? null : res.durationMs,
      byteSize: res.text === null ? null : new TextEncoder().encode(res.text).length,
      html: res.ok ? res.text : null,
      error: res.ok ? null : res.error,
    };
  } catch (err) {
    return {
      url,
      ok: false,
      status: null,
      httpsUsed: url.startsWith("https://"),
      responseTimeMs: null,
      byteSize: null,
      html: null,
      error: err instanceof Error ? err.message : "Fetch failed",
    };
  }
}

function normalizeUrl(base: string, href: string): string | null {
  try {
    const u = new URL(href, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

function findLinkedPages(baseUrl: string, html: string): string[] {
  const $ = cheerio.load(html);
  const base = new URL(baseUrl);
  const candidates: { url: string; score: number }[] = [];
  const patterns: [RegExp, number][] = [
    [/about/i, 3],
    [/contact/i, 2],
    [/service/i, 2],
  ];

  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    if (!href) return;
    const resolved = normalizeUrl(baseUrl, href);
    if (!resolved) return;
    const u = new URL(resolved);
    if (u.hostname !== base.hostname) return;

    const text = `${href} ${$(el).text()}`;
    for (const [pattern, score] of patterns) {
      if (pattern.test(text)) {
        candidates.push({ url: resolved, score });
        break;
      }
    }
  });

  const seen = new Set<string>();
  return candidates
    .sort((a, b) => b.score - a.score)
    .filter((c) => {
      if (seen.has(c.url)) return false;
      seen.add(c.url);
      return true;
    })
    .slice(0, 2)
    .map((c) => c.url);
}

function extractSignals(html: string, allHtml: string[]) {
  const $ = cheerio.load(html);
  const bodyText = $("body").text().replace(/\s+/g, " ").trim();
  const wordCount = bodyText ? bodyText.split(" ").length : 0;

  const images = $("img");
  const imagesWithAlt = images.filter((_, el) => Boolean($(el).attr("alt")?.trim())).length;

  const combinedHtml = allHtml.join("\n").toLowerCase();
  const detectedTechnologies = Object.entries(TECH_SIGNATURES)
    .filter(([signature]) => combinedHtml.includes(signature))
    .map(([, name]) => name)
    .filter((name, i, arr) => arr.indexOf(name) === i);

  const trustKeywordHits = TRUST_KEYWORDS.filter((kw) => combinedHtml.includes(kw));

  const links = $("a[href]");
  let internalLinkCount = 0;
  links.each((_, el) => {
    const href = $(el).attr("href") ?? "";
    if (href.startsWith("/") || href.startsWith("#")) internalLinkCount++;
  });

  return {
    title: $("title").first().text().trim() || null,
    metaDescription: $('meta[name="description"]').attr("content")?.trim() || null,
    hasViewportMeta: $('meta[name="viewport"]').length > 0,
    wordCount,
    imageCount: images.length,
    imagesWithAlt,
    internalLinkCount,
    hasContactForm: $("form").length > 0,
    hasPhoneLink: $('a[href^="tel:"]').length > 0,
    hasEmailLink: $('a[href^="mailto:"]').length > 0,
    hasPrivacyPolicyLink: /privacy/i.test(combinedHtml),
    trustKeywordHits,
    detectedTechnologies,
    likelyJsRendered: wordCount < 80 && $("script").length > 3,
  };
}

function scoreFrom(signals: ReturnType<typeof extractSignals>, homepage: FetchedPage) {
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

  const designScore = clamp(
    40 + (signals.title ? 15 : 0) + (signals.metaDescription ? 15 : 0) + (signals.imageCount > 0 ? 15 : 0) + (signals.hasViewportMeta ? 15 : 0),
  );
  const mobileScore = clamp(signals.hasViewportMeta ? 75 : 25);
  const uxScore = clamp(
    30 + Math.min(signals.internalLinkCount, 15) * 2 + (signals.hasContactForm ? 20 : 0) + (signals.hasPhoneLink || signals.hasEmailLink ? 15 : 0),
  );
  const conversionScore = clamp(
    20 + (signals.hasContactForm ? 30 : 0) + (signals.hasPhoneLink ? 20 : 0) + (signals.hasEmailLink ? 15 : 0) + (signals.trustKeywordHits.length > 0 ? 15 : 0),
  );
  const contentScore = clamp(
    signals.likelyJsRendered ? 30 : 25 + Math.min(signals.wordCount / 20, 55),
  );
  const trustScore = clamp(
    20 + signals.trustKeywordHits.length * 8 + (signals.hasPrivacyPolicyLink ? 15 : 0) + (homepage.httpsUsed ? 20 : 0),
  );
  const performanceScore = clamp(
    homepage.responseTimeMs === null
      ? 40
      : homepage.responseTimeMs < 500
        ? 90
        : homepage.responseTimeMs < 1200
          ? 70
          : homepage.responseTimeMs < 2500
            ? 50
            : 30,
  );
  const technicalScore = clamp(
    (homepage.httpsUsed ? 40 : 0) + (signals.hasViewportMeta ? 20 : 0) + (signals.metaDescription ? 20 : 0) + (signals.detectedTechnologies.length > 0 ? 20 : 10),
  );

  const overallScore = clamp(
    (designScore + uxScore + mobileScore + performanceScore + conversionScore + contentScore + trustScore + technicalScore) / 8,
  );

  return {
    overallScore,
    designScore,
    uxScore,
    mobileScore,
    performanceScore,
    conversionScore,
    contentScore,
    trustScore,
    technicalScore,
  };
}

export async function analyzeWebsite(websiteUrl: string): Promise<WebsiteAnalysis> {
  const url = websiteUrl.startsWith("http") ? websiteUrl : `https://${websiteUrl}`;
  const homepage = await fetchPage(url);

  if (!homepage.ok || !homepage.html) {
    return {
      homepage,
      additionalPages: [],
      signals: null,
      scores: null,
      topProblems: [],
      recommendedImprovements: [],
      reasoning: `The website could not be reached (${homepage.error ?? "unknown error"}). No audit could be performed.`,
      methodologyNote:
        "Homepage fetch failed, so no HTML was available to analyze. This is not a fabricated low score — no score was computed at all.",
    };
  }

  const linkedUrls = findLinkedPages(url, homepage.html);
  const additionalPages = await Promise.all(linkedUrls.map(fetchPage));
  const allHtml = [homepage.html, ...additionalPages.map((p) => p.html).filter((h): h is string => Boolean(h))];

  const signals = extractSignals(homepage.html, allHtml);
  const scores = scoreFrom(signals, homepage);

  const topProblems: string[] = [];
  const recommendedImprovements: string[] = [];

  if (!signals.hasViewportMeta) {
    topProblems.push("No responsive viewport meta tag detected — the site likely doesn't adapt to mobile screens.");
    recommendedImprovements.push("Add a responsive viewport meta tag and verify layout on mobile devices.");
  }
  if (!signals.hasContactForm && !signals.hasPhoneLink && !signals.hasEmailLink) {
    topProblems.push("No contact form, phone link, or email link found on the homepage.");
    recommendedImprovements.push("Add a clear, low-friction way to contact the business directly from the homepage.");
  }
  if (!signals.metaDescription) {
    topProblems.push("Missing meta description — hurts search-result click-through and basic SEO.");
    recommendedImprovements.push("Add a concise meta description summarizing the business for search engines.");
  }
  if (signals.imageCount > 0 && signals.imagesWithAlt / signals.imageCount < 0.5) {
    topProblems.push("Most images are missing alt text — an accessibility and SEO gap.");
    recommendedImprovements.push("Add descriptive alt text to images, especially product/service photos.");
  }
  if (signals.likelyJsRendered) {
    topProblems.push("Homepage returned very little text content in the raw HTML — likely a JavaScript-rendered site, which limits how much this analysis could see.");
  }
  if (!homepage.httpsUsed) {
    topProblems.push("Site is not served over HTTPS — a trust and security signal to visitors and search engines.");
    recommendedImprovements.push("Move the site to HTTPS with a valid TLS certificate.");
  }

  const reasoning =
    `Analyzed ${1 + additionalPages.filter((p) => p.ok).length} page(s) at ${url}. ` +
    `Scores are derived from concrete signals in the fetched HTML (viewport tag, contact methods, ` +
    `meta description, image alt coverage, response time, HTTPS, detected trust keywords/technologies) ` +
    `— not a simulated or invented audit.`;

  return {
    homepage,
    additionalPages,
    signals,
    scores,
    topProblems,
    recommendedImprovements,
    reasoning,
    methodologyNote:
      "Heuristic, code-based analysis of statically-fetched HTML. No headless browser was used, so this " +
      "cannot verify actual rendered mobile layout, visual design quality, or true page-load performance " +
      "(Lighthouse-style). Performance score is based on a single fetch's response time only. " +
      "JavaScript-rendered (SPA) sites may show artificially low content/design scores because their " +
      "real content isn't in the initial HTML.",
  };
}
