/**
 * Evidence grounding (audit F-09). The research model returns "evidence" statements, each
 * with a `sourceUrl` it claims the statement came from. Those URLs were previously stored
 * as-is, so a model could cite a page that was never fetched — and the UI would present it
 * as a sourced fact. This validates each claim against the pages that were ACTUALLY fetched:
 *
 *   SUPPORTED         cites a fetched page, and the page text contains the statement's key terms
 *   WEAK_SUPPORT      cites a fetched page, but few of the statement's key terms appear in it
 *   URL_NOT_FETCHED   cites a URL that was not among the fetched pages → the URL is dropped
 *   NO_SOURCE         cites nothing
 *
 * Honest limits: this is a lexical check (do the claim's significant words appear in the
 * cited page?), not semantic verification, and it cannot prove a claim TRUE — only that it
 * is not obviously detached from the retrieved text. Anything not SUPPORTED has its
 * confidence capped and is labelled in the statement text itself, so it can never read as a
 * plain sourced fact downstream (including in client-facing reports).
 */

export type GroundingStatus = "SUPPORTED" | "WEAK_SUPPORT" | "URL_NOT_FETCHED" | "NO_SOURCE";

export interface FetchedPage {
  url: string;
  text: string;
}

export interface GroundedEvidence {
  statement: string;
  sourceUrl: string | null;
  sourceType: "WEBSITE_PAGE" | "MANUAL";
  confidence: number;
  status: GroundingStatus;
}

/** Share of the statement's key terms that must appear in the cited page to count as supported. */
export const SUPPORT_THRESHOLD = 0.5;
/** Below this many key terms there is too little signal to judge support lexically. */
const MIN_KEY_TERMS = 3;

const CONFIDENCE_CAP: Record<Exclude<GroundingStatus, "SUPPORTED">, number> = {
  WEAK_SUPPORT: 55,
  NO_SOURCE: 50,
  URL_NOT_FETCHED: 40,
};

const ANNOTATION: Record<Exclude<GroundingStatus, "SUPPORTED">, string> = {
  WEAK_SUPPORT: " (weakly supported by the cited page — treat as unverified)",
  NO_SOURCE: " (unverified — not tied to a fetched page)",
  URL_NOT_FETCHED: " (unverified — the cited source was not among the pages retrieved)",
};

const STOPWORDS = new Set(
  "that this with from have been were will your their they them than then also into about over more most some such only very each other which while where when what would could should these those there here being does done make made like just upon onto".split(
    " ",
  ),
);

/** host (no www) + path (no trailing slash) + query; fragment ignored. Null if not an http(s) URL. */
export function normalizeSourceUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    return `${host}${path}${u.search}`;
  } catch {
    return null;
  }
}

/** Distinct significant words (4+ chars, not stopwords), lower-cased. */
export function keyTerms(statement: string): string[] {
  const words = statement.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? [];
  return [...new Set(words.filter((w) => w.length >= 4 && !STOPWORDS.has(w)))];
}

/** Fraction (0–1) of key terms present in `text`, or null when there are too few terms to judge. */
export function supportScore(statement: string, text: string): number | null {
  const terms = keyTerms(statement);
  if (terms.length < MIN_KEY_TERMS) return null;
  const haystack = text.toLowerCase();
  return terms.filter((t) => haystack.includes(t)).length / terms.length;
}

export function groundEvidence(
  claim: { statement: string; sourceUrl: string; confidence: number },
  fetched: FetchedPage[],
): GroundedEvidence {
  const downgrade = (status: Exclude<GroundingStatus, "SUPPORTED">, keepUrl: string | null): GroundedEvidence => ({
    statement: `${claim.statement}${ANNOTATION[status]}`,
    sourceUrl: keepUrl,
    sourceType: keepUrl ? "WEBSITE_PAGE" : "MANUAL",
    confidence: Math.min(claim.confidence, CONFIDENCE_CAP[status]),
    status,
  });

  const claimed = claim.sourceUrl.trim();
  if (!claimed) return downgrade("NO_SOURCE", null);

  const key = normalizeSourceUrl(claimed);
  const page = key ? fetched.find((p) => normalizeSourceUrl(p.url) === key) : undefined;
  if (!page) return downgrade("URL_NOT_FETCHED", null);

  const score = supportScore(claim.statement, page.text);
  // Too few terms to judge → the fetched, correctly cited page is all the evidence we have.
  if (score !== null && score < SUPPORT_THRESHOLD) return downgrade("WEAK_SUPPORT", page.url);

  return {
    statement: claim.statement,
    sourceUrl: page.url, // the URL we actually fetched, not the model's spelling of it
    sourceType: "WEBSITE_PAGE",
    confidence: claim.confidence,
    status: "SUPPORTED",
  };
}
