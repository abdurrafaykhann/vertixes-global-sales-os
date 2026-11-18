/**
 * Data completeness: how much of the basic, outreach-relevant information we hold for a lead. Pure and
 * transparent: every point is a named field, so the UI can say exactly what's missing. It measures what is
 * PRESENT, not how good the lead is (that is the lead score's job).
 */

export interface CompletenessInput {
  website?: string | null;
  industry?: string | null;
  location?: string | null;
  description?: string | null;
  contacts: { name?: string | null; email?: string | null; phone?: string | null; linkedinUrl?: string | null }[];
}

export interface CompletenessItem {
  key: string;
  label: string;
  present: boolean;
  weight: number;
}

export interface Completeness {
  score: number; // 0-100
  items: CompletenessItem[];
  missing: string[];
}

const filled = (v?: string | null) => Boolean(v && v.trim());

export function computeCompleteness(input: CompletenessInput): Completeness {
  const named = input.contacts.some((c) => filled(c.name) && c.name!.trim().toLowerCase() !== "general contact");
  const items: CompletenessItem[] = [
    { key: "website", label: "Website", present: filled(input.website), weight: 20 },
    { key: "email", label: "Email address", present: input.contacts.some((c) => filled(c.email)), weight: 25 },
    { key: "phone", label: "Phone number", present: input.contacts.some((c) => filled(c.phone)), weight: 15 },
    { key: "person", label: "Named contact person", present: named, weight: 15 },
    { key: "linkedin", label: "LinkedIn", present: input.contacts.some((c) => filled(c.linkedinUrl)), weight: 5 },
    { key: "industry", label: "Industry", present: filled(input.industry), weight: 5 },
    { key: "location", label: "Location", present: filled(input.location), weight: 5 },
    { key: "description", label: "Description", present: filled(input.description), weight: 10 },
  ];
  const score = items.reduce((s, i) => s + (i.present ? i.weight : 0), 0);
  return { score, items, missing: items.filter((i) => !i.present).map((i) => i.label) };
}
