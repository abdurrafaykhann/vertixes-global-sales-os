import type { LeadProvider } from "./lead-provider";
import { NotConfiguredLeadProvider } from "./lead-provider";
import { GooglePlacesProvider } from "./google-places-provider";

/**
 * Google Places is preferred when configured (real websites/phone
 * numbers, better data quality) — free OSM discovery (triggered
 * separately via the n8n workflow, see campaigns.ts) is the fallback
 * so discovery never fully breaks if the API key is removed or the
 * monthly usage cap is hit.
 */
export function getLeadProvider(): LeadProvider {
  const googlePlaces = new GooglePlacesProvider();
  if (googlePlaces.isConfigured()) return googlePlaces;
  return new NotConfiguredLeadProvider();
}
