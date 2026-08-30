/**
 * The fixed set of internal fields a CSV column can be mapped to.
 * Grouped by which model they end up on — see
 * server/services/csv-import.ts for how a mapped row becomes an
 * IngestLeadInput.
 */
export const IMPORT_FIELDS = [
  { key: "companyName", label: "Company Name", group: "Company", required: true },
  { key: "website", label: "Website", group: "Company", required: false },
  { key: "domain", label: "Domain", group: "Company", required: false },
  { key: "industry", label: "Industry", group: "Company", required: false },
  { key: "location", label: "Location", group: "Company", required: false },
  { key: "companySize", label: "Company Size", group: "Company", required: false },
  { key: "description", label: "Description", group: "Company", required: false },

  { key: "contactName", label: "Contact Name", group: "Contact", required: false },
  { key: "firstName", label: "First Name", group: "Contact", required: false },
  { key: "lastName", label: "Last Name", group: "Contact", required: false },
  { key: "jobTitle", label: "Job Title", group: "Contact", required: false },
  { key: "email", label: "Email", group: "Contact", required: false },
  { key: "phone", label: "Phone", group: "Contact", required: false },
  { key: "linkedinUrl", label: "LinkedIn URL", group: "Contact", required: false },
  { key: "facebookUrl", label: "Facebook URL", group: "Contact", required: false },
  { key: "instagramUrl", label: "Instagram URL", group: "Contact", required: false },

  { key: "source", label: "Source", group: "Lead", required: false },
  { key: "notes", label: "Notes", group: "Lead", required: false },
  { key: "externalId", label: "External ID", group: "Lead", required: false },
  { key: "leadScore", label: "Lead Score", group: "Lead", required: false },
] as const;

export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]["key"];

export type ColumnMapping = Partial<Record<ImportFieldKey, string>>;

// Header aliases for automatic suggestion — normalized (lowercase,
// stripped of spaces/underscores/punctuation) before comparison.
const ALIASES: Record<ImportFieldKey, string[]> = {
  // "name" is intentionally here (not just on contactName below) — for
  // lead-list CSVs (the common case) a bare "name" column is the
  // business name, not a person's name. companyName is iterated first
  // in IMPORT_FIELDS, so it claims a bare "name" header before
  // contactName's turn comes, matching that more common convention.
  companyName: ["companyname", "company", "business", "businessname", "organization", "org", "name"],
  website: ["website", "url", "site", "web"],
  domain: ["domain"],
  industry: ["industry", "sector", "vertical"],
  location: ["location", "city", "address", "region"],
  companySize: ["companysize", "size", "employees", "employeecount"],
  description: ["description", "about", "summary"],
  contactName: ["contactname", "person", "fullname", "contact"],
  firstName: ["firstname", "fname"],
  lastName: ["lastname", "surname", "lname"],
  jobTitle: ["jobtitle", "title", "role", "position"],
  email: ["email", "emailaddress", "e-mail"],
  phone: ["phone", "phonenumber", "tel", "telephone", "mobile"],
  linkedinUrl: ["linkedin", "linkedinurl", "linkedinprofile"],
  facebookUrl: ["facebook", "facebookurl", "fb"],
  instagramUrl: ["instagram", "instagramurl", "ig"],
  source: ["source", "provider", "leadsource"],
  notes: ["notes", "note", "comment", "comments"],
  externalId: ["externalid", "id", "recordid", "leadid"],
  leadScore: ["leadscore", "score"],
};

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Best-effort automatic column → field suggestion, always user-correctable. */
export function suggestColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<string>();

  for (const field of IMPORT_FIELDS) {
    const aliases = ALIASES[field.key];
    const match = headers.find((h) => !used.has(h) && aliases.includes(normalizeHeader(h)));
    if (match) {
      mapping[field.key] = match;
      used.add(match);
    }
  }

  return mapping;
}
