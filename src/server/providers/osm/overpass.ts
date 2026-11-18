import type { OsmFilter } from "./categories";
import { isValidEmail, normalizeDomain } from "@/lib/normalize";

/**
 * Pure helpers for talking to Overpass: build a query, normalise what comes back. No network here,
 * so it is fully unit-testable. Everything extracted is a literal OSM tag value — nothing is inferred.
 */

export interface BoundingBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** Larger than this (degrees) is a country/continent: refuse rather than hammer a public server. */
export const MAX_BBOX_SPAN_DEGREES = 1.5;

export function bboxSpan(b: BoundingBox): { lat: number; lon: number } {
  return { lat: Math.abs(b.north - b.south), lon: Math.abs(b.east - b.west) };
}

export function bboxTooLarge(b: BoundingBox): boolean {
  const s = bboxSpan(b);
  return s.lat > MAX_BBOX_SPAN_DEGREES || s.lon > MAX_BBOX_SPAN_DEGREES;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/**
 * Builds the Overpass QL. With `requireWebsite`, only elements that carry a website tag are returned
 * (the common case: a lead we can't reach or research without a site is of little use).
 */
export function buildOverpassQuery(args: {
  filters: OsmFilter[];
  bbox: BoundingBox;
  limit: number;
  requireWebsite: boolean;
  timeoutSeconds?: number;
}): string {
  const { filters, bbox, limit, requireWebsite } = args;
  const box = `(${bbox.south},${bbox.west},${bbox.north},${bbox.east})`;
  const lines: string[] = [];
  for (const { key, value } of filters) {
    const base = `nwr["${esc(key)}"="${esc(value)}"]`;
    if (requireWebsite) {
      lines.push(`  ${base}["website"]${box};`);
      lines.push(`  ${base}["contact:website"]${box};`);
    } else {
      lines.push(`  ${base}${box};`);
    }
  }
  // Over-fetch a little: some results are dropped as duplicates or nameless.
  const out = Math.min(Math.max(limit * 3, 20), 150);
  return `[out:json][timeout:${args.timeoutSeconds ?? 50}];\n(\n${lines.join("\n")}\n);\nout tags center ${out};`;
}

export interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  tags?: Record<string, string>;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
}

export interface OsmCandidate {
  name: string;
  website?: string;
  phone?: string;
  email?: string;
  address?: string;
  /** Stable link back to the OSM object — recorded as the source of every value below. */
  osmUrl: string;
}

/** OSM stores multiple values as "a;b". Take the first non-empty one. */
function firstValue(v: string | undefined): string | undefined {
  const first = v?.split(";")[0]?.trim();
  return first ? first : undefined;
}

function normalizeWebsite(raw: string | undefined): string | undefined {
  const v = firstValue(raw);
  if (!v) return undefined;
  const withProto = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withProto);
    if (!u.hostname.includes(".")) return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

function buildAddress(tags: Record<string, string>): string | undefined {
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  const parts = [street, tags["addr:city"], tags["addr:state"] ?? tags["addr:province"], tags["addr:postcode"]].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : undefined;
}

/** Turns one Overpass element into a candidate, or null when it has no usable name. */
export function normalizeElement(el: OverpassElement): OsmCandidate | null {
  const tags = el.tags ?? {};
  const name = tags.name?.trim();
  if (!name) return null; // never invent a company name

  const emailRaw = firstValue(tags.email ?? tags["contact:email"]);
  const email = emailRaw && isValidEmail(emailRaw) ? emailRaw.toLowerCase() : undefined;

  return {
    name,
    website: normalizeWebsite(tags.website ?? tags["contact:website"]),
    phone: firstValue(tags.phone ?? tags["contact:phone"]),
    email,
    address: buildAddress(tags),
    osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
  };
}

/** Normalises and de-duplicates (same name on the same site, or same name without one), capped at `limit`. */
export function normalizeElements(elements: OverpassElement[], limit: number): OsmCandidate[] {
  const seen = new Set<string>();
  const out: OsmCandidate[] = [];
  for (const el of elements) {
    const c = normalizeElement(el);
    if (!c) continue;
    const key = `${c.name.toLowerCase()}|${normalizeDomain(c.website) ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}
