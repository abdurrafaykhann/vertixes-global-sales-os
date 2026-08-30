import { z } from "zod";

// Canonical lead-discovery candidate schema, per the n8n workflow
// contract in docs/workflows.md §Automated lead discovery.
export const discoveryCandidateSchema = z.object({
  companyName: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  domain: z.string().nullable().optional(),
  industry: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  companySize: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  contactName: z.string().nullable().optional(),
  firstName: z.string().nullable().optional(),
  lastName: z.string().nullable().optional(),
  jobTitle: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  linkedin: z.string().nullable().optional(),
  source: z.string().nullable().optional(),
  sourceProvider: z.string().nullable().optional(),
  sourceRecordId: z.string().nullable().optional(),
  discoveryJobId: z.string().nullable().optional(),
});
export type DiscoveryCandidate = z.infer<typeof discoveryCandidateSchema>;

export const leadIngestionSchema = z.object({
  jobId: z.string().min(1),
  campaignId: z.string().nullable().optional(),
  source: z.string().default("AUTOMATED"),
  sourceProvider: z.string().nullable().optional(),
  candidates: z.array(discoveryCandidateSchema).default([]),
});

export const DISCOVERY_JOB_STATUSES = [
  "RUNNING",
  "DISCOVERY_STARTED",
  "SEARCHING",
  "COLLECTING_RESULTS",
  "CLEANING_DATA",
  "VALIDATING",
  "SENDING_RESULTS",
  "COMPLETED",
  "PARTIAL",
  "FAILED",
] as const;

export const jobStatusSchema = z.object({
  jobId: z.string().min(1),
  campaignId: z.string().nullable().optional(),
  status: z.enum(DISCOVERY_JOB_STATUSES),
  stage: z.string().nullable().optional(),
  statistics: z.record(z.string(), z.unknown()).nullable().optional(),
  error: z
    .union([z.string(), z.record(z.string(), z.unknown())])
    .nullable()
    .optional(),
});
