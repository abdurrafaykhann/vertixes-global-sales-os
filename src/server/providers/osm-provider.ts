import type { LeadProvider, LeadSearchQuery, LeadSearchResult } from "./lead-provider";
import { SUPPORTED_INDUSTRY_LABELS, resolveOsmFilters } from "./osm/categories";
import {
  bboxTooLarge,
  buildOverpassQuery,
  normalizeElements,
  type BoundingBox,
  type OverpassElement,
} from "./osm/overpass";
import { CRAWLER_USER_AGENT } from "@/server/security/safe-fetch";

/**
 * Free lead discovery from OpenStreetMap (ODbL data): Nominatim to find the place, Overpass to list
 * matching businesses inside it. Replaces the old n8n workflow, which lived outside the repo.
 *
 * Honest by construction: it returns only what OSM literally holds. A business with no website, phone
 * or email in OSM is returned without them (the enrichment step looks for them on the business's own
 * site); nothing is guessed, and an industry with no OSM mapping is refused instead of approximated.
 *
 * Usage-policy friendly: identifying User-Agent, one geocode + one Overpass query per discovery, no
 * retries hammering a server (it moves to the next mirror instead).
 */

export class OsmUnsupportedIndustryError extends Error {
  constructor(industry: string) {
    super(
      `OpenStreetMap discovery doesn't have a category for "${industry}". Try one of: ${SUPPORTED_INDUSTRY_LABELS.join(", ")}.`,
    );
    this.name = "OsmUnsupportedIndustryError";
  }
}
export class OsmLocationNotFoundError extends Error {
  constructor(location: string) {
    super(`Couldn't find "${location}" on OpenStreetMap. Try a city or region name, like "Austin, TX".`);
    this.name = "OsmLocationNotFoundError";
  }
}
export class OsmLocationTooLargeError extends Error {
  constructor(location: string) {
    super(`"${location}" is too large to search in one go. Use a city, county or metro area.`);
    this.name = "OsmLocationTooLargeError";
  }
}
export class OsmServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OsmServiceError";
  }
}

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const DEFAULT_OVERPASS_URLS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const GEOCODE_TIMEOUT_MS = 15_000;
const OVERPASS_TIMEOUT_MS = 80_000;

function overpassUrls(): string[] {
  const configured = process.env.OVERPASS_URLS?.split(",").map((s) => s.trim()).filter(Boolean);
  return configured && configured.length > 0 ? configured : DEFAULT_OVERPASS_URLS;
}

function userAgent(): string {
  return process.env.OSM_USER_AGENT?.trim() || CRAWLER_USER_AGENT;
}

type FetchFn = typeof fetch;

export class OsmLeadProvider implements LeadProvider {
  readonly name = "openstreetmap";

  constructor(private readonly fetchImpl: FetchFn = fetch) {}

  isConfigured(): boolean {
    return true; // free and keyless
  }

  /** Nominatim → bounding box. Exposed for tests. */
  async geocode(location: string): Promise<BoundingBox> {
    const url = `${NOMINATIM_URL}?${new URLSearchParams({ q: location, format: "jsonv2", limit: "1" })}`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        headers: { "User-Agent": userAgent(), Accept: "application/json" },
        signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
      });
    } catch (err) {
      throw new OsmServiceError(`Couldn't reach the OpenStreetMap geocoder: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!res.ok) throw new OsmServiceError(`The OpenStreetMap geocoder responded ${res.status}.`);

    const rows = (await res.json()) as { boundingbox?: string[] }[];
    const bb = rows[0]?.boundingbox;
    if (!bb || bb.length !== 4) throw new OsmLocationNotFoundError(location);
    // Nominatim order: [south, north, west, east]
    const [south, north, west, east] = bb.map(Number);
    if ([south, north, west, east].some((n) => !Number.isFinite(n))) throw new OsmLocationNotFoundError(location);
    return { south, west, north, east };
  }

  private async runOverpass(query: string): Promise<OverpassElement[]> {
    const failures: string[] = [];
    for (const url of overpassUrls()) {
      try {
        const res = await this.fetchImpl(url, {
          method: "POST",
          headers: { "User-Agent": userAgent(), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          body: new URLSearchParams({ data: query }).toString(),
          signal: AbortSignal.timeout(OVERPASS_TIMEOUT_MS),
        });
        if (!res.ok) {
          failures.push(`${new URL(url).host}: HTTP ${res.status}`);
          continue; // busy or rate-limited: try the next mirror instead of retrying this one
        }
        const body = (await res.json()) as { elements?: OverpassElement[] };
        return body.elements ?? [];
      } catch (err) {
        failures.push(`${new URL(url).host}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    throw new OsmServiceError(`OpenStreetMap's data servers are busy or unreachable right now (${failures.join("; ")}). Try again in a few minutes.`);
  }

  async search(query: LeadSearchQuery): Promise<LeadSearchResult[]> {
    const filters = resolveOsmFilters(query.industry);
    if (!filters) throw new OsmUnsupportedIndustryError(query.industry);

    const bbox = await this.geocode(query.location);
    if (bboxTooLarge(bbox)) throw new OsmLocationTooLargeError(query.location);

    const overpassQuery = buildOverpassQuery({
      filters,
      bbox,
      limit: query.limit,
      requireWebsite: query.requireWebsite ?? true,
    });
    const elements = await this.runOverpass(overpassQuery);

    return normalizeElements(elements, query.limit).map((c) => ({
      company: {
        name: c.name,
        website: c.website,
        location: c.address ?? query.location,
        industry: query.industry,
        source: "OpenStreetMap",
        technologies: [],
      },
      contact: c.phone || c.email ? { phone: c.phone, email: c.email } : undefined,
      sourceUrl: c.osmUrl,
    }));
  }
}
