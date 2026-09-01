import { db } from "@/server/db";
import type { Prisma } from "@prisma/client";
import type { ColumnMapping } from "@/lib/csv-import/fields";
import { parseCsv, mapRow, validateMappedRow, type MappedRow } from "./csv-import";
import { buildLeadIngestionIndex, ingestLead } from "./lead-ingestion";
import { logActivity } from "./activity";
import { normalizeDomain } from "@/lib/normalize";
import { createBackgroundJob } from "./background-jobs";
import { after } from "next/server";

export type RowOutcome = "new" | "existing" | "invalid";

export interface AnalyzedRow {
  rowIndex: number;
  mapped: MappedRow;
  outcome: RowOutcome;
  errors: string[];
  duplicateOf?: string; // existing company name, if a duplicate
}

export interface ImportAnalysis {
  totalRows: number;
  newCount: number;
  existingCount: number;
  invalidCount: number;
  truncated: boolean;
  // Bounded to keep the response reasonable for large files — full
  // counts above are always accurate for every row, this is a sample
  // for the review UI (invalid rows first, since those need attention).
  sampleRows: AnalyzedRow[];
}

const MAX_SAMPLE_ROWS = 300;

/**
 * Validation + duplicate detection, read-only — no writes. Used for
 * the "Validation" and "Duplicate Detection" preview steps before the
 * user confirms the import. The actual import (importCsvBatch) re-runs
 * this same logic against fresh data rather than trusting a
 * client-cached analysis, since the DB may have changed since preview.
 */
export async function analyzeImport(csvText: string, mapping: ColumnMapping): Promise<ImportAnalysis> {
  const { rows, truncated } = parseCsv(csvText);
  const index = await buildLeadIngestionIndex();

  let newCount = 0;
  let existingCount = 0;
  let invalidCount = 0;
  const sampleRows: AnalyzedRow[] = [];
  const seenInFile = new Set<string>(); // domain or lowercased name seen earlier in this same file

  rows.forEach((raw, i) => {
    const mapped = mapRow(raw, mapping);
    const validation = validateMappedRow(mapped);

    if (!validation.valid) {
      invalidCount++;
      if (sampleRows.length < MAX_SAMPLE_ROWS) {
        sampleRows.push({ rowIndex: i, mapped, outcome: "invalid", errors: validation.errors });
      }
      return;
    }

    const domainKey = normalizeDomain(mapped.company.domain || mapped.company.website);
    const key = domainKey ?? mapped.company.name.trim().toLowerCase();
    const existingCompany =
      (domainKey ? index.byDomain.get(domainKey) : undefined) ??
      index.byName.get(mapped.company.name.trim().toLowerCase());

    const outcome: RowOutcome = existingCompany || seenInFile.has(key) ? "existing" : "new";
    seenInFile.add(key);

    if (outcome === "existing") existingCount++;
    else newCount++;

    if (sampleRows.length < MAX_SAMPLE_ROWS) {
      sampleRows.push({
        rowIndex: i,
        mapped,
        outcome,
        errors: [],
        duplicateOf: existingCompany?.name,
      });
    }
  });

  return {
    totalRows: rows.length,
    newCount,
    existingCount,
    invalidCount,
    truncated,
    sampleRows,
  };
}

export interface CreateImportBatchInput {
  name: string;
  fileName: string;
  csvText: string;
  columnMapping: ColumnMapping;
  duplicateStrategy: "skip" | "update";
  campaignId?: string;
  createdById?: string;
  autoPipeline?: boolean;
}

export async function createImportBatch(input: CreateImportBatchInput) {
  const { rows } = parseCsv(input.csvText);

  const batch = await db.importBatch.create({
    data: {
      name: input.name,
      fileName: input.fileName,
      campaignId: input.campaignId,
      columnMapping: input.columnMapping as Prisma.InputJsonValue,
      duplicateStrategy: input.duplicateStrategy,
      rawCsv: input.csvText,
      totalRows: rows.length,
      createdById: input.createdById,
      autoPipeline: input.autoPipeline ?? false,
      status: "QUEUED",
    },
  });

  after(async () => {
    try {
      await runImportBatch(batch.id);
    } catch (err) {
      console.error(`Import batch ${batch.id} crashed:`, err);
    }
  });

  return batch;
}

async function runImportBatch(batchId: string) {
  const batch = await db.importBatch.findUnique({ where: { id: batchId } });
  if (!batch) return;

  await db.importBatch.update({ where: { id: batchId }, data: { status: "VALIDATING", progress: 5 } });

  const mapping = batch.columnMapping as ColumnMapping;
  const { rows } = parseCsv(batch.rawCsv);

  await db.importBatch.update({ where: { id: batchId }, data: { status: "IMPORTING", progress: 10 } });

  const index = await buildLeadIngestionIndex();
  const strategy = batch.duplicateStrategy === "update" ? "update" : "skip";

  let imported = 0;
  let updated = 0;
  let duplicates = 0;
  let invalid = 0;
  const errorReport: { row: number; errors: string[] }[] = [];
  const touchedLeadIds: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const mapped = mapRow(rows[i], mapping);
    const validation = validateMappedRow(mapped);

    if (!validation.valid) {
      invalid++;
      errorReport.push({ row: i + 1, errors: validation.errors });
    } else {
      try {
        const result = await ingestLead({
          company: mapped.company,
          contact: mapped.contact,
          campaignId: batch.campaignId ?? undefined,
          sourceType: "CSV",
          sourceName: batch.fileName,
          externalId: mapped.externalId,
          notes: mapped.notes,
          leadScore: mapped.leadScore,
          importBatchId: batch.id,
          duplicateStrategy: strategy,
          index,
        });

        if (result.outcome === "created") imported++;
        else if (result.outcome === "duplicate_updated") updated++;
        else duplicates++;
        if (result.leadId) touchedLeadIds.push(result.leadId);
      } catch (err) {
        invalid++;
        errorReport.push({
          row: i + 1,
          errors: [err instanceof Error ? err.message : "Import failed for this row"],
        });
      }
    }

    if (i % 10 === 0 || i === rows.length - 1) {
      const progress = 10 + Math.round(((i + 1) / rows.length) * 88);
      await db.importBatch.update({
        where: { id: batchId },
        data: {
          progress,
          importedCount: imported,
          updatedCount: updated,
          duplicateCount: duplicates,
          invalidCount: invalid,
        },
      });
    }
  }

  await db.importBatch.update({
    where: { id: batchId },
    data: {
      status: "COMPLETED",
      progress: 100,
      importedCount: imported,
      updatedCount: updated,
      duplicateCount: duplicates,
      invalidCount: invalid,
      errorReport: errorReport as unknown as Prisma.InputJsonValue,
      completedAt: new Date(),
    },
  });

  await logActivity({
    type: "LEAD_IMPORTED",
    message: `CSV import "${batch.name}" completed — ${imported} imported, ${updated} updated, ${duplicates} duplicates skipped, ${invalid} invalid (of ${rows.length} rows).`,
  });

  if (batch.autoPipeline && touchedLeadIds.length > 0) {
    try {
      await createBackgroundJob("AUTO_PIPELINE", touchedLeadIds, batch.createdById ?? undefined);
    } catch (err) {
      console.error(`Auto-pipeline job for import batch ${batchId} could not be created:`, err);
    }
  }
}

export async function listImportBatches() {
  return db.importBatch.findMany({
    orderBy: { createdAt: "desc" },
    include: { campaign: true, _count: { select: { leads: true } } },
  });
}

export async function getImportBatch(id: string) {
  return db.importBatch.findUnique({
    where: { id },
    include: { campaign: true, leads: { include: { company: true } } },
  });
}
