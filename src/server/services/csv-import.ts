import Papa from "papaparse";
import type { ColumnMapping } from "@/lib/csv-import/fields";
import { isValidEmail, isPlausibleUrlOrDomain, sanitizeCsvText } from "@/lib/normalize";
import type { IngestCompanyInput, IngestContactInput } from "./lead-ingestion";

export const MAX_CSV_ROWS = 5000;
export const MAX_CSV_BYTES = 8 * 1024 * 1024; // 8MB

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
  truncated: boolean;
}

export function parseCsv(text: string): ParsedCsv {
  const result = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
    transform: (value) => sanitizeCsvText(value),
  });

  const headers = result.meta.fields ?? [];
  const rows = result.data;
  const truncated = rows.length > MAX_CSV_ROWS;

  return { headers, rows: truncated ? rows.slice(0, MAX_CSV_ROWS) : rows, truncated };
}

export interface MappedRow {
  company: IngestCompanyInput;
  contact?: IngestContactInput;
  externalId?: string;
  notes?: string;
  leadScore?: number;
}

export function mapRow(row: Record<string, string>, mapping: ColumnMapping): MappedRow {
  const get = (key: keyof ColumnMapping) => {
    const col = mapping[key];
    if (!col) return undefined;
    const value = row[col];
    return value ? value.trim() : undefined;
  };

  const contactName =
    get("contactName") ||
    [get("firstName"), get("lastName")].filter(Boolean).join(" ").trim() ||
    undefined;

  const leadScoreRaw = get("leadScore");
  const leadScore = leadScoreRaw && !Number.isNaN(Number(leadScoreRaw)) ? Number(leadScoreRaw) : undefined;

  return {
    company: {
      name: get("companyName") ?? "",
      website: get("website"),
      domain: get("domain"),
      industry: get("industry"),
      location: get("location"),
      sizeRange: get("companySize"),
      description: get("description"),
      source: get("source"),
    },
    contact:
      contactName ||
      get("email") ||
      get("phone") ||
      get("linkedinUrl") ||
      get("facebookUrl") ||
      get("instagramUrl") ||
      get("jobTitle")
        ? {
            name: contactName,
            jobTitle: get("jobTitle"),
            email: get("email"),
            phone: get("phone"),
            linkedinUrl: get("linkedinUrl"),
            facebookUrl: get("facebookUrl"),
            instagramUrl: get("instagramUrl"),
          }
        : undefined,
    externalId: get("externalId"),
    notes: get("notes"),
    leadScore,
  };
}

export interface RowValidation {
  valid: boolean;
  errors: string[];
}

export function validateMappedRow(row: MappedRow): RowValidation {
  const errors: string[] = [];

  if (!row.company.name) errors.push("Missing company name");
  if (row.company.website && !isPlausibleUrlOrDomain(row.company.website)) {
    errors.push(`Invalid website: "${row.company.website}"`);
  }
  if (row.company.domain && !isPlausibleUrlOrDomain(row.company.domain)) {
    errors.push(`Invalid domain: "${row.company.domain}"`);
  }
  if (row.contact?.email && !isValidEmail(row.contact.email)) {
    errors.push(`Invalid email: "${row.contact.email}"`);
  }

  return { valid: errors.length === 0, errors };
}
