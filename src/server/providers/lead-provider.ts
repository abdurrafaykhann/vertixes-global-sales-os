import type { CompanyInput } from "@/lib/validation/crm";

export interface LeadSearchQuery {
  industry: string;
  location: string;
  companySizeRange?: string;
  limit: number;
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
  search(query: LeadSearchQuery): Promise<CompanyInput[]>;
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
  async search(): Promise<CompanyInput[]> {
    throw new LeadProviderNotConfiguredError();
  }
}

export function getLeadProvider(): LeadProvider {
  return new NotConfiguredLeadProvider();
}
