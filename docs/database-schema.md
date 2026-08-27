# Database Schema — Vertixes Global AI Sales & Agency OS

Relational structure via Prisma/PostgreSQL. JSON fields are used only for
genuinely flexible AI output (structured research payloads, score
breakdowns) — never as a substitute for real columns/relations.

This document describes the target schema across all phases. Each phase
in `implementation-plan.md` adds the tables it needs; earlier phases do
not need to wait for later tables to exist.

## Core identity & CRM

**User** — id, email, name, passwordHash, role (`ADMIN` initially, schema
allows more), createdAt.

**Company** — id, name, domain, website, industry, location, sizeRange,
estimatedRevenue, description, technologies (String[]), source,
createdAt, updatedAt.

**Contact** — id, companyId → Company, name, jobTitle, email, phone,
linkedinUrl, sourceUrl (where it was found), isVerified, createdAt.

**Lead** — id, companyId → Company, campaignId → Campaign, status
(`NEW`→`WON`/`LOST`, matches CRM pipeline in `workflows.md`), leadScore,
websiteScore, aiOpportunityScore, researchStatus (`PENDING`/`RUNNING`/
`DONE`/`FAILED`), sourceType (`N8N`/`CSV`/`MANUAL` — implemented Phase
4, see §Lead ingestion below), sourceName?, externalId?, notes?,
importBatchId? → ImportBatch, createdAt, updatedAt. One Lead per
Company per Campaign.

## Lead ingestion — implemented (Phase 4)

**ImportBatch** — id, name, fileName, campaignId? → Campaign,
columnMapping (Json), duplicateStrategy (`skip`/`update`), rawCsv (the
uploaded file's text, kept for later inspection — never served
publicly, only readable via the authenticated batch-detail API), status
(`QUEUED`/`VALIDATING`/`IMPORTING`/`COMPLETED`/`FAILED`/`CANCELLED`),
progress (0–100), totalRows, importedCount, updatedCount,
duplicateCount, invalidCount, errorReport (Json — `{row, errors[]}[]`),
errorMessage?, createdById? → User, createdAt, completedAt?.

No separate `CSVLead` model — CSV rows become ordinary `Company`/
`Contact`/`Lead` rows via the exact same ingestion function every other
source uses (see agent-system.md's future n8n note and
workflows.md §Lead ingestion pipeline). `ImportBatch` only tracks the
job, the same way `WorkflowRun` tracks a research job — it never owns
business data.

**Campaign** — id, name, industry, location, companySizeRange,
opportunityFocus, targetLeadCount, status, createdBy → User, createdAt.

**Activity** — id, companyId?, leadId?, opportunityId?, type
(enum: e.g. `LEAD_DISCOVERED`, `RESEARCH_COMPLETED`, `OUTREACH_SENT`,
`REPLY_RECEIVED`, `MEETING_BOOKED`, ...), message, metadata (Json),
createdAt. Powers the CRM timeline and global Activity Center.

## Research & evidence — implemented (Phase 4)

**ResearchReport** — id, companyId → Company, workflowRunId (unique,
links back to the job that produced it), summary, businessModel,
services, targetCustomers, industryNotes, observedProcesses (Json
string[]), technology (Json string[]), customerExperience,
automationOpportunities (Json string[]), unknowns (String[] — explicit
"couldn't determine this" list), researchConfidence (0–100), createdAt.
Has one optional `WebsiteAudit` and many `Evidence`/`Problem` rows.

**Evidence** — id, researchReportId? / websiteAuditId? (whichever
collected it), statement, sourceUrl?, sourceType
(`WEBSITE_PAGE`/`PUBLIC_PROFILE`/`SEARCH_RESULT`/`MANUAL`), confidence
(0–100), capturedAt. Linked to zero or more `Problem`s via the
`ProblemEvidence` join table (many-to-many) rather than owning a
problemId directly, so the same fetched fact can support both the
report and multiple problems without reassigning ownership.

**Problem** — id, companyId → Company, researchReportId →
ResearchReport, statement, whyItMatters, potentialImpact, confidence
(0–100), confidenceTier (`CONFIRMED_OBSERVATION`/`STRONG_INFERENCE`/
`WEAK_INFERENCE`), createdAt. Evidence via `ProblemEvidence`.

**ProblemEvidence** — join table, `@@id([problemId, evidenceId])`.

**WebsiteAudit** — id, companyId → Company, researchReportId (unique,
optional — a report has at most one audit), overallScore,
designScore, uxScore, mobileScore, performanceScore, conversionScore,
contentScore, trustScore, technicalScore (all nullable — null means
"not measured", never a fabricated 0), topProblems (Json string[]),
recommendedImprovements (Json string[]), reasoning, methodologyNote
(states exactly what was/wasn't actually checked), createdAt.

**WorkflowRun** — id, workflowType (`COMPANY_RESEARCH` so far),
companyId → Company, leadId? → Lead, status
(`QUEUED`/`RUNNING`/`COMPLETED`/`FAILED`/`CANCELLED`), currentStage
(String?), progress (0–100), n8nExecutionId? (unused until Phase 9),
startedAt?, finishedAt?, errorMessage?, retryCount, createdAt,
updatedAt. See workflows.md §Research job architecture.

**WebsiteConcept** — id, companyId → Company, status
(`DRAFT`/`READY`/`SENT`), redesignOpportunity (`HIGH`/`MEDIUM`/`LOW`/
`NONE`), previewUrl, generatedHtml/assets ref (via storage provider),
basedOnResearchReportId → ResearchReport, createdAt.

## Products (what Vertixes Global sells)

**Agent** — id, name, slug, description, category, capabilities
(String[]), problemsSolved (String[]), industries (String[]),
integrations (String[]), inputRequirements, output,
deploymentRequirements, estImplementationDays, setupPrice, monthlyPrice,
status (`ACTIVE`/`DRAFT`/`ARCHIVED`), demoUrl, documentationUrl,
n8nWorkflowId, tags (String[]), createdAt, updatedAt.

**CaseStudy** — id, title, clientName, industry, problem, solution,
implementation, results, metrics (Json), technologies (String[]),
approvedClaims (String[] — the only claims the AI is allowed to cite),
mediaUrls (String[]), createdAt. Related to Agents via
**AgentCaseStudy** join table.

## Matching & strategy — implemented (Phase 4)

**SolutionMatch** — id, companyId → Company, researchReportId →
ResearchReport, problemId? → Problem, agentId → Agent, matchScore
(0–100), reasoning, rank, createdAt. The AI is only ever shown real,
active `Agent` records and can only reference one by `slug`; an
unrecognized slug is silently dropped rather than trusted, so a
`SolutionMatch` row can never point at a product that doesn't exist.

**SalesIntelligence** (renamed from the originally-planned
`SalesStrategy` once built — same purpose) — id, researchReportId →
ResearchReport (unique, one per report), opportunityScore (0–100),
salesAngle, primaryProblemId?/secondaryProblemId? → Problem,
recommendedCta, likelyObjections (Json `{objection, response}[]`),
talkingPoints (Json string[]), internalNotes?, createdAt.
**Internal-only** — never read by client report generation.

**Opportunity** — not yet built (Phase 5). `SolutionMatch` and
`SalesIntelligence` already exist per-`ResearchReport` today; Phase 5
will add the `Opportunity` model to aggregate them with a weighted
score and pipeline status, per `workflows.md` §Prioritization.

## Client-facing reports — implemented (Phase 4)

**ClientReport** — id, companyId → Company, researchReportId →
ResearchReport, status (`GENERATING`/`PENDING_APPROVAL`/`APPROVED`/
`PUBLISHED`/`ARCHIVED` — the UI shows the absence of a row as
"NOT_GENERATED"), publicToken? (unique, cryptographically random,
only meaningful once published), ctaUrl?/ctaLabel? (from
`CLIENT_REPORT_CTA_URL`/`CLIENT_REPORT_CTA_LABEL` env config),
publishedVersionId? → ClientReportVersion (unique — which version is
currently live), approvedById? → User, approvedAt?, publishedAt?,
revokedAt?, createdAt, updatedAt.

**ClientReportVersion** — id, clientReportId → ClientReport,
versionNumber, content (Json — validated against
`clientReportContentSchema`, see agent-system.md §Client-facing
allowlist), changeNote (e.g. "Generated from research", "Edited",
"Regenerated after additional research"), createdAt. Versions are
never deleted or overwritten — editing or regenerating always creates
a new row, so prior drafts stay available for audit.

**ReportEvent** — id, clientReportId → ClientReport, type
(`VIEWED`/`CTA_CLICKED`), createdAt. Deliberately minimal analytics —
no IP address, no user-agent, no fingerprinting.

No separate `ReportApproval` model was added: approval/publish/revoke
state lives directly on `ClientReport` (`approvedById`/`approvedAt`/
`publishedAt`/`revokedAt`), and every transition is also logged to the
existing `Activity` timeline (`CLIENT_REPORT_GENERATED`/`_APPROVED`/
`_PUBLISHED`/`_REVOKED`) — reusing what Phase 2 already built rather
than duplicating an audit trail.

## Outreach & conversation

**Outreach** — id, opportunityId → Opportunity, contactId → Contact,
channel (`EMAIL`/`LINKEDIN`), messageType (`INITIAL`/`FOLLOWUP`),
subject, body, status (`DRAFT`/`PENDING_APPROVAL`/`APPROVED`/`SENT`/
`REJECTED`), generatedBy (AI model/version), approvedBy → User?,
sentAt, createdAt.

**Conversation** — id, opportunityId → Opportunity, contactId → Contact,
channel, status, salesStage, createdAt.

**Message** — id, conversationId → Conversation, direction (`INBOUND`/
`OUTBOUND`), body, sentAt, aiIntent (enum from `workflows.md` §17),
aiSentiment, aiRecommendedResponse, createdAt.

**FollowUp** — id, opportunityId → Opportunity, sequenceDay, status
(`SCHEDULED`/`SENT`/`SKIPPED`/`STOPPED`), scheduledFor, stopReason?,
createdAt.

**Meeting** — id, opportunityId → Opportunity, contactId → Contact,
scheduledFor, calendarEventId, status, createdAt.

**Proposal** — id, opportunityId → Opportunity, agentIds (via join table
**ProposalAgent**), totalSetupPrice, totalMonthlyPrice, status, sentAt,
createdAt.

## Automation & platform

**WorkflowRun** — see §Research & evidence above (implemented in
Phase 4 with `companyId`/`leadId` relations rather than a generic
`relatedEntityType`/`relatedEntityId` pair, since every workflow type
so far is scoped to a company). A future workflow type that isn't
company-scoped can add its own nullable relation column the same way.

**Integration** — id, type (`AI`/`EMAIL`/`N8N`/`CALENDAR`/`SEARCH`/
`STORAGE`), name, status (`CONFIGURED`/`NOT_CONFIGURED`/`ERROR`),
configJson (non-secret config only — secrets stay in env vars),
lastCheckedAt.

**Settings** — id, key, value (Json), updatedBy → User, updatedAt.
Singleton-style rows for AI provider choice, sending limits, scoring
weights, escalation threshold, etc.

**AuditLog** — id, userId? (null = system/AI), action, entityType,
entityId, before (Json)?, after (Json)?, createdAt. Every approval,
send, and autonomous AI action is logged here.

## Indexing notes

- Foreign keys everywhere listed above; add composite indexes on
  `(companyId, status)`-style hot paths (Lead, Opportunity, Conversation
  lookups) and on `Activity(companyId, createdAt)` for timelines.
- `pgvector` column added to `ResearchReport`/`CaseStudy` in the phase
  that needs semantic search (Phase 4+), not before.
