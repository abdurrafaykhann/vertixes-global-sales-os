/**
 * Maps a free-text industry ("Dental practice", "Home services") to OpenStreetMap tag filters.
 *
 * Deliberately conservative: only well-established OSM tags are used, and an industry that matches
 * nothing resolves to `null` so the caller can say "unsupported" — it never guesses a category and
 * never returns unrelated businesses. Matching is by keyword (case-insensitive, word-prefix) so
 * "Dentists", "dental clinic" and "Orthodontics" all resolve.
 */

export interface OsmFilter {
  key: string;
  value: string;
}

interface CategoryRule {
  label: string;
  keywords: string[];
  filters: OsmFilter[];
}

const f = (key: string, value: string): OsmFilter => ({ key, value });

export const OSM_CATEGORY_RULES: CategoryRule[] = [
  { label: "Dentists", keywords: ["dent", "orthodon"], filters: [f("amenity", "dentist")] },
  {
    label: "Medical and healthcare",
    keywords: ["clinic", "medical", "doctor", "physician", "healthcare", "health care", "gp practice"],
    filters: [f("amenity", "clinic"), f("amenity", "doctors"), f("amenity", "dentist")],
  },
  { label: "Veterinary", keywords: ["vet", "animal hospital", "animal clinic"], filters: [f("amenity", "veterinary")] },
  { label: "Pharmacies", keywords: ["pharmac", "chemist", "drugstore"], filters: [f("amenity", "pharmacy")] },
  { label: "Law firms", keywords: ["law", "legal", "attorney", "solicitor", "lawyer"], filters: [f("office", "lawyer")] },
  { label: "Accounting", keywords: ["account", "bookkeep", "tax prep"], filters: [f("office", "accountant")] },
  {
    label: "Real estate",
    keywords: ["real estate", "realty", "estate agen", "property"],
    filters: [f("office", "estate_agent")],
  },
  { label: "Insurance", keywords: ["insur"], filters: [f("office", "insurance")] },
  { label: "Architecture", keywords: ["architect"], filters: [f("office", "architect")] },
  {
    label: "Construction and trades",
    keywords: ["construction", "contractor", "builder", "building"],
    filters: [f("craft", "builder"), f("office", "construction_company"), f("craft", "roofer")],
  },
  {
    label: "Home services",
    keywords: ["home service", "trades", "tradesperson", "handyman"],
    filters: [
      f("craft", "plumber"),
      f("craft", "electrician"),
      f("craft", "hvac"),
      f("craft", "roofer"),
      f("craft", "painter"),
      f("craft", "carpenter"),
    ],
  },
  { label: "Plumbing", keywords: ["plumb"], filters: [f("craft", "plumber")] },
  { label: "Electricians", keywords: ["electric"], filters: [f("craft", "electrician")] },
  { label: "HVAC", keywords: ["hvac", "heating", "air condition"], filters: [f("craft", "hvac")] },
  { label: "Roofing", keywords: ["roof"], filters: [f("craft", "roofer")] },
  { label: "Landscaping", keywords: ["landscap", "garden"], filters: [f("craft", "gardener")] },
  {
    label: "Fitness and wellness",
    keywords: ["fitness", "gym", "wellness", "yoga", "pilates"],
    filters: [f("leisure", "fitness_centre"), f("shop", "massage")],
  },
  {
    label: "Beauty and salons",
    keywords: ["beauty", "salon", "hair", "barber", "spa"],
    filters: [f("shop", "hairdresser"), f("shop", "beauty")],
  },
  { label: "Auto repair", keywords: ["auto repair", "car repair", "mechanic", "garage"], filters: [f("shop", "car_repair")] },
  { label: "Car dealerships", keywords: ["car dealer", "auto dealer", "dealership"], filters: [f("shop", "car")] },
  { label: "Restaurants", keywords: ["restaurant", "dining"], filters: [f("amenity", "restaurant")] },
  { label: "Cafes", keywords: ["cafe", "coffee"], filters: [f("amenity", "cafe")] },
  { label: "Bakeries", keywords: ["bakery", "bakeries"], filters: [f("shop", "bakery")] },
  { label: "Florists", keywords: ["florist"], filters: [f("shop", "florist")] },
  { label: "Hotels and lodging", keywords: ["hotel", "lodging", "guest house", "hospitality"], filters: [f("tourism", "hotel"), f("tourism", "guest_house")] },
  { label: "Travel agencies", keywords: ["travel agen"], filters: [f("shop", "travel_agency")] },
  { label: "Childcare and schools", keywords: ["childcare", "daycare", "nursery", "preschool"], filters: [f("amenity", "childcare")] },
  { label: "Driving schools", keywords: ["driving school"], filters: [f("amenity", "driving_school")] },
  { label: "Photographers", keywords: ["photograph"], filters: [f("craft", "photographer")] },
  { label: "Catering", keywords: ["cater"], filters: [f("craft", "caterer")] },
  { label: "IT and software", keywords: ["software", "it services", "it consult", "tech"], filters: [f("office", "it")] },
  { label: "Consulting", keywords: ["consult"], filters: [f("office", "consulting")] },
  { label: "Marketing and advertising", keywords: ["marketing", "advertis"], filters: [f("office", "advertising_agency")] },
  { label: "Staffing", keywords: ["staffing", "recruit", "employment"], filters: [f("office", "employment_agent")] },
  { label: "Logistics", keywords: ["logistic", "freight", "shipping", "transport"], filters: [f("office", "logistics")] },
  {
    label: "Manufacturing",
    keywords: ["manufactur", "fabricat", "factory", "industrial"],
    filters: [f("man_made", "works"), f("craft", "metal_construction")],
  },
];

/** The categories the provider can search, for error messages and UI hints. */
export const SUPPORTED_INDUSTRY_LABELS: string[] = OSM_CATEGORY_RULES.map((r) => r.label);

const MAX_FILTERS = 8;

function matches(industry: string, keyword: string): boolean {
  // Word-prefix match: "dent" matches "dental"/"dentists" but "law" does not match "outlaw".
  const re = new RegExp(`(^|[^a-z])${keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
  return re.test(industry);
}

/** Returns the de-duplicated OSM filters for an industry, or null when nothing matches. */
export function resolveOsmFilters(industry: string): OsmFilter[] | null {
  const text = industry.trim().toLowerCase();
  if (!text) return null;

  const seen = new Set<string>();
  const out: OsmFilter[] = [];
  for (const rule of OSM_CATEGORY_RULES) {
    if (!rule.keywords.some((k) => matches(text, k))) continue;
    for (const filter of rule.filters) {
      const id = `${filter.key}=${filter.value}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(filter);
    }
  }
  return out.length > 0 ? out.slice(0, MAX_FILTERS) : null;
}
