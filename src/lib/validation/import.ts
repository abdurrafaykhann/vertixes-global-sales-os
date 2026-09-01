import { z } from "zod";

export const columnMappingSchema = z.record(z.string(), z.string());

export const analyzeImportSchema = z.object({
  csvText: z.string().min(1),
  columnMapping: columnMappingSchema,
});

export const createImportSchema = z.object({
  name: z.string().min(1),
  fileName: z.string().min(1),
  csvText: z.string().min(1),
  columnMapping: columnMappingSchema,
  duplicateStrategy: z.enum(["skip", "update"]).default("skip"),
  campaignId: z.string().optional(),
  autoPipeline: z.boolean().optional(),
});
