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

**Contact** — id, companyId → Company, name, jobTitle, email, linkedinUrl,
sourceUrl (where it was found), isVerified, createdAt.

**Lead** — id, companyId → Company, campaignId → Campaign, status
(`NEW`→`WON`/`LOST`, matches CRM pipeline in `workflows.md`), leadScore,
websiteScore, aiOpportunityScore, researchStatus (`PENDING`/`RUNNING`/
`DONE`/`FAILED`), createdAt, updatedAt. One Lead per Company per
Campaign.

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

## Matching & strategy

**SolutionMatch** — id, companyId → Company, problemId → Problem,
agentId → Agent, matchScore (0–100), reasoning, rank, createdAt.

**SalesStrategy** — id, companyId → Company, primaryPainPoint, salesAngle,
valueProposition, recommendedOffer, bestCta, objections (Json),
createdAt.

**Opportunity** — id, companyId → Company (unique per active
opportunity), opportunityScore, scoreBreakdown (Json: businessFit,
problemSeverity, solutionFit, budgetPotential, evidenceConfidence,
contactability — matches the weights in `workflows.md` §Prioritization),
tier (`LOW`/`MEDIUM`/`HIGH`/`VERY_HIGH`), primarySolutionMatchId,
secondarySolutionMatchId, salesStrategyId, websiteConceptId?, status,
createdAt, updatedAt.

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
