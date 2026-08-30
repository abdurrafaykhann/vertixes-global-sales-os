import type { LeadProvider, LeadSearchQuery, LeadSearchResult } from "./lead-provider";
import { getGooglePlacesUsage, recordGooglePlacesUsage } from "@/server/services/settings";

/**
 * Real business discovery via the Places API (New). Two calls per
 * search: one Text Search (Pro SKU, $32/1,000, 5,000 free/month — cheap,
 * used once per campaign) to find candidates, then one Place Details
 * call per candidate (Enterprise SKU, $35/1,000, only 1,000 free/month —
 * the expensive part, since `websiteUri`/`nationalPhoneNumber` are
 * Enterprise-tier fields) to get a real website/phone. Never fabricates
 * — a candidate with no website/phone on file at Google is returned
 * with those fields simply absent, not guessed.
 *
 * A monthly usage cap (server/services/settings.ts) stops Place Details
 * calls before they'd exceed Google's free allowance, throwing so the
 * caller (campaigns.ts) can fall back to free OSM discovery instead of
 * silently starting to bill.
 */
export class GooglePlacesQuotaExceededError extends Error {
  constructor() {
    super("Google Places monthly usage cap reached — falling back to free discovery.");
    this.name = "GooglePlacesQuotaExceededError";
  }
}

const TEXT_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";
const PLACE_DETAILS_URL = "https://places.googleapis.com/v1/places";
const FETCH_TIMEOUT_MS = 10000;

interface TextSearchPlace {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
}

interface PlaceDetails {
  displayName?: { text: string };
  formattedAddress?: string;
  websiteUri?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
}

async function fetchJson<T>(url: string, apiKey: string, fieldMask: string, body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": fieldMask,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Google Places API responded ${res.status}: ${text.slice(0, 300)}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

export class GooglePlacesProvider implements LeadProvider {
  readonly name = "google_places";

  private get apiKey() {
    return process.env.GOOGLE_PLACES_API_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async search(query: LeadSearchQuery): Promise<LeadSearchResult[]> {
    const apiKey = this.apiKey;
    if (!apiKey) throw new Error("Google Places API key not configured.");

    // Text Search — cheap (Pro SKU), fields kept below the Enterprise
    // threshold so this call never itself bills at the expensive tier.
    const searchResult = await fetchJson<{ places?: TextSearchPlace[] }>(
      TEXT_SEARCH_URL,
      apiKey,
      "places.id,places.displayName,places.formattedAddress",
      { textQuery: `${query.industry} in ${query.location}`, maxResultCount: Math.min(query.limit, 20) },
    );
    const places = searchResult.places ?? [];
    if (places.length === 0) return [];

    // Place Details (the expensive Enterprise-tier call) — capped so a
    // campaign can never silently run past the free monthly allowance.
    const { remaining } = await getGooglePlacesUsage();
    if (remaining <= 0) throw new GooglePlacesQuotaExceededError();

    const affordable = places.slice(0, Math.min(places.length, remaining, query.limit));
    let callsMade = 0;

    const results: LeadSearchResult[] = [];
    for (const place of affordable) {
      callsMade++;
      try {
        const details = await fetchJson<PlaceDetails>(
          `${PLACE_DETAILS_URL}/${place.id}`,
          apiKey,
          "displayName,formattedAddress,websiteUri,nationalPhoneNumber,internationalPhoneNumber",
        );
        const name = details.displayName?.text ?? place.displayName?.text;
        if (!name) continue; // never invent a company name

        results.push({
          company: {
            name,
            website: details.websiteUri,
            location: details.formattedAddress ?? place.formattedAddress,
            industry: query.industry,
            source: "Google Places",
            technologies: [],
          },
          contact:
            details.nationalPhoneNumber || details.internationalPhoneNumber
              ? { phone: details.nationalPhoneNumber ?? details.internationalPhoneNumber }
              : undefined,
        });
      } catch (err) {
        // One bad Place Details lookup shouldn't fail the whole batch.
        console.error(`Google Places details lookup failed for ${place.id}:`, err);
      }
    }

    await recordGooglePlacesUsage(callsMade);
    return results;
  }
}
