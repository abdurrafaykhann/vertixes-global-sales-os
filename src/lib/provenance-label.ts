/**
 * Pure presentation logic for field provenance (audit F-07). Kept free of server imports so
 * it is trivially testable and safe to use from server or client components.
 */
export type FactTone = "verified" | "unverified" | "unavailable" | "unknown";

export interface FactLike {
  status: "VERIFIED" | "UNVERIFIED" | "UNAVAILABLE";
  method: "USER_ENTERED" | "CSV_IMPORT" | "PROVIDER_DATA" | "WEBSITE_SCRAPE" | "AI_INFERRED" | "INBOUND_REPLY";
  sourceUrl: string | null;
  sourceName: string | null;
}

export interface FactLabel {
  tone: FactTone;
  label: string;
  href: string | null;
}

const METHOD_LABEL: Record<FactLike["method"], string> = {
  USER_ENTERED: "entered manually",
  CSV_IMPORT: "from CSV import",
  PROVIDER_DATA: "from discovery provider",
  WEBSITE_SCRAPE: "from company website",
  AI_INFERRED: "AI-inferred",
  INBOUND_REPLY: "stated in a reply",
};

/** Only http(s) URLs are ever rendered as links. */
function safeHref(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** `null` means no provenance row exists — data that predates tracking, or was never checked. */
export function describeFact(fact: FactLike | null): FactLabel {
  if (!fact) return { tone: "unknown", label: "Source not recorded", href: null };

  const href = safeHref(fact.sourceUrl);
  switch (fact.status) {
    case "VERIFIED":
      return { tone: "verified", label: `Verified ${METHOD_LABEL[fact.method]}`, href };
    case "UNAVAILABLE":
      return { tone: "unavailable", label: "Searched, not found", href };
    case "UNVERIFIED": {
      const via = fact.sourceName ? ` (${fact.sourceName})` : "";
      return { tone: "unverified", label: `Unverified · ${METHOD_LABEL[fact.method]}${via}`, href };
    }
  }
}
