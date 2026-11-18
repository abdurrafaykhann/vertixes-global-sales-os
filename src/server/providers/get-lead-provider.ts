import type { LeadProvider } from "./lead-provider";
import { GooglePlacesProvider } from "./google-places-provider";
import { OsmLeadProvider } from "./osm-provider";

/**
 * Google Places is preferred when configured (real websites/phone numbers, better data quality, but
 * billed past a monthly cap). Free OpenStreetMap discovery is the default otherwise, and the fallback
 * if Places fails or hits its cap, so discovery never fully breaks.
 */
export function getLeadProviders(): LeadProvider[] {
  const providers: LeadProvider[] = [];
  const googlePlaces = new GooglePlacesProvider();
  if (googlePlaces.isConfigured()) providers.push(googlePlaces);
  providers.push(new OsmLeadProvider());
  return providers;
}

/** The preferred provider (first in the fallback order). */
export function getLeadProvider(): LeadProvider {
  return getLeadProviders()[0];
}
