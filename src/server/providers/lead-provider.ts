import type { CompanyInput } from "@/lib/validation/crm";

export interface LeadSearchQuery {
  industry: string;
  location: string;
  companySizeRange?: string;
  limit: number;
  /** Only return businesses that list a website (default true for providers that support it). */
  requireWebsite?: boolean;
}

export interface LeadSearchResult {
  company: CompanyInput;
  contact?: {
    name?: string;
    email?: string;
    phone?: string;
  };
  /** Where this record came from (e.g. the OpenStreetMap object URL); recorded as the fact's source. */
  sourceUrl?: string;
}

/**
 * Finds real companies matching a campaign's criteria. No implementation
 * may fabricate contact information — every returned company/contact
 * must be traceable to `source`/`sourceUrl`. Until a real data source is
 * configured, `NotConfiguredLeadProvider` is used and campaigns must be
 * populated manually (Add Lead) instead of silently faking results.
 */
export interface LeadProvider {
  readonly name: string;
  isConfigured(): boolean;
  search(query: LeadSearchQuery): Promise<LeadSearchResult[]>;
}

export class LeadProviderNotConfiguredError extends Error {
  constructor() {
    super(
      "No lead discovery provider is configured. Add companies manually, or configure a search/data provider in Settings.",
    );
    this.name = "LeadProviderNotConfiguredError";
  }
}

export class NotConfiguredLeadProvider implements LeadProvider {
  readonly name = "none";
  isConfigured() {
    return false;
  }
  async search(): Promise<LeadSearchResult[]> {
    throw new LeadProviderNotConfiguredError();
  }
}
