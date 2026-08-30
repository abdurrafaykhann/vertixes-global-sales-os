export interface WebsiteConceptListRow {
  id: string;
  status: "GENERATING" | "READY" | "FAILED";
  previewUrl: string;
  headline: string | null;
  createdAt: string;
  errorMessage: string | null;
  company: {
    id: string;
    name: string;
    industry: string | null;
    website: string | null;
  };
  lead: { id: string } | null;
}
