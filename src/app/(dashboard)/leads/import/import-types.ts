export interface PreviewResponse {
  fileName: string;
  csvText: string;
  totalRows: number;
  truncated: boolean;
  headers: string[];
  sampleRows: Record<string, string>[];
  suggestedMapping: Record<string, string>;
}

export interface AnalyzedRow {
  rowIndex: number;
  mapped: {
    company: { name: string; website?: string; industry?: string; location?: string };
    contact?: { name?: string; email?: string };
  };
  outcome: "new" | "existing" | "invalid";
  errors: string[];
  duplicateOf?: string;
}

export interface ImportAnalysis {
  totalRows: number;
  newCount: number;
  existingCount: number;
  invalidCount: number;
  truncated: boolean;
  sampleRows: AnalyzedRow[];
}

export interface ImportBatchRow {
  id: string;
  name: string;
  fileName: string;
  status: "QUEUED" | "VALIDATING" | "IMPORTING" | "COMPLETED" | "FAILED" | "CANCELLED";
  progress: number;
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  duplicateCount: number;
  invalidCount: number;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  campaign: { id: string; name: string } | null;
}
