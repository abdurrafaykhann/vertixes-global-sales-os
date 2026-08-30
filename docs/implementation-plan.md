# Implementation Plan — Vertixes Global AI Sales & Agency OS

_Deployment: Vercel project is connected to GitHub
(abdurrafaykhann/vertixes-global-sales-system) — a push to `master`
now triggers an automatic production deployment._

Build order is fixed: do not start a later phase until the previous one
runs, is tested, and its data operations/UI are verified. Each phase ends
with: run the app, exercise the feature, check DB rows, check API
responses, fix errors — only then move on.

## Phase 1 — Foundation (current phase)
- Next.js (App Router, TS) project scaffold, Tailwind, dark-first design
  tokens matching the brand direction (minimal, Linear/Vercel/Stripe-like).
- PostgreSQL + Prisma wired up (local dev DB via Docker or a managed
  free-tier instance — whichever the user has available).
- Prisma schema for: `User`, `Settings`, `Integration`, `AuditLog`
  (enough to support auth + a real settings/config screen).
- Auth (Auth.js credentials), single seeded admin user.
- Dashboard shell: sidebar nav (matches §30 IA), top bar, empty
  Overview page, theme toggle.
- `AIProvider` interface + one working adapter (whichever key the user
  provides first), config surfaced in Settings as configured/not.
- Demo-data seed script skeleton (empty until Phase 2+ entities exist).
- **Exit check:** app boots, admin can log in, sidebar navigates between
  empty section pages, Settings shows integration status correctly for
  configured vs. unconfigured providers.

## Phase 2 — CRM
- `Company`, `Contact`, `Lead`, `Campaign`, `Activity` tables + API
  routes (`/api/companies`, `/api/contacts`, `/api/leads`,
  `/api/campaigns`) with zod validation.
- Lead table UI: search/filter/sort/bulk actions per §6.
- Campaign creation form → creates `Campaign` + placeholder `Lead`
  rows (real `LeadProvider` search wired in this phase using whatever
  data source is configured; clearly marked "requires configuration" if
  none is).
- Company/opportunity timeline UI driven entirely by `Activity`.
- Demo data: 10 companies, 15 contacts, multiple campaigns, activity
  history — flagged `isDemo`.
- **Exit check:** create a campaign → leads appear → open a lead →
  timeline renders → bulk status change works → demo data deletable.

### Phase 2 addendum — CSV Lead Import (added Phase 4) — done
- Shared ingestion layer (`server/services/lead-ingestion.ts`,
  `ingestLead()`) refactored in as the single entrypoint for manual
  "Add Lead", CSV import, and the campaign auto-discovery loop — no
  per-source business logic, no separate CSV-lead model. See
  workflows.md §Lead ingestion pipeline for the full architecture,
  normalization, and dedup rules.
- `ImportBatch` job model + `/leads/import` wizard: Upload → Preview →
  Column Mapping (alias-suggested, always user-correctable) → Validate
  & Duplicate Detection → Confirm (batch name, campaign, duplicate
  strategy) → async import with live progress → Results, plus a Past
  Imports history table.
- `Lead.sourceType`/`sourceName`/`importBatchId` provenance fields,
  shown as a Source column on the Leads table (`CSV`/`Discovery`/
  `Manual`), analytics-ready per the spec even though the analytics
  views themselves are a later phase.
- **Exit check — verified with a real 10-row CSV** covering every
  required case: normal rows, non-standard headers (auto-mapped
  correctly), missing optional fields, an invalid email, an invalid
  URL, an empty row, a row matching an existing company by domain
  (correctly classified `existing`, zero duplicate `Company` created,
  its new contact added to the existing company), a duplicate email
  across two different company rows (deduped to one `Contact`),
  Unicode content (CJK/Cyrillic/accents — parsed and stored correctly),
  a quoted field containing commas, and a formula-injection attempt
  (`=cmd|'/c calc'!A1`) — confirmed neutralized (stored as
  `'=cmd|'/c calc'!A1`, never evaluated) both in the API response and
  directly in Postgres. Import produced 6 imported / 0 updated / 1
  duplicate skipped / 3 invalid, matching the analysis preview exactly.
  Verified end-to-end: the imported "Sunrise Bakery Co" lead appeared
  immediately in the Leads table and its detail page, its Timeline
  showed "imported via CSV (test-import.csv)", and clicking through to
  Research ran the real Phase 4 pipeline unmodified — for a
  deliberately fake domain, it correctly reported the business model,
  services, and technology as `unknowns` rather than fabricating them,
  proving a CSV-imported lead is fully compatible with the existing
  research/report system with zero special-casing.

## Phase 3 — Agent Inventory
- `Agent`, `CaseStudy`, `AgentCaseStudy` tables + `/api/agents`,
  `/api/case-studies`.
- Inventory UI: list/add/edit/duplicate/archive/view-demo per §11.
- Seed the 5 initial agents (§41) + 3 case studies as real inventory
  rows (not hardcoded UI strings).
- **Exit check:** CRUD on an agent persists and round-trips through the
  UI; archived agents are excluded from matching later.

## Phase 4 — Research — done
- `ResearchReport`, `Evidence`, `Problem`, `ProblemEvidence`,
  `WebsiteAudit`, `WorkflowRun` tables added (see database-schema.md).
- `WebsiteAnalyzer` (`server/providers/website-analyzer.ts`): fetches
  the homepage + up to 2 linked About/Contact/Services pages directly
  (no scraping API — free-first), parses with `cheerio`, and computes
  8 category scores from deterministic heuristics (see
  agent-system.md §3). Handles unreachable sites and likely-JS-rendered
  SPAs honestly rather than fabricating a score.
- Business Research Agent (`server/services/research.ts`): feeds
  fetched page text + known company fields to `AIProvider` (task
  `research.summarize`), producing a `ResearchReport` with an explicit
  `unknowns` list and per-claim `Evidence` rows.
- Problem Discovery Agent: feeds the report + a numbered evidence list
  to `AIProvider` (task `problem.discover`); problems can only cite
  evidence by index, and an empty result is valid and expected when
  nothing is well-supported.
- Async job architecture: `WorkflowRun` (workflowType
  `COMPANY_RESEARCH`), fire-and-forget executor, poll-based status —
  see workflows.md §Research job architecture for the full stage list
  and the n8n handoff contract.
- API: `POST /api/research` (start), `GET /api/research?leadId=`
  (list jobs), `GET /api/research/[jobId]` (status),
  `POST /api/research/[jobId]/retry`, `GET
  /api/research/company/[companyId]` (report + audit + evidence +
  problems bundle).
- UI: `ResearchPanel` on the lead detail page — Start/Re-run Research,
  a live stage checklist while running, error + Retry on failure, and
  a full `ResearchReportView` (summary, business intelligence, website
  audit with score bars, problems with confidence-tier badges and
  linked evidence, full evidence list) once complete.
- **Exit check — verified:** ran research against a real public
  company website (not seeded demo data); confirmed a reachable site
  produces a `WebsiteAudit` with real 8 category scores and a
  `ResearchReport` with source-linked `Evidence`; confirmed an
  unreachable/missing website produces an honest partial result instead
  of fabricated data; confirmed retry works after a forced failure.
  See the Phase 4 commit message for the exact scenario tested.

### Phase 4 addendum — Report system (Internal + Client-facing) — done
- `SolutionMatch` and `SalesIntelligence` (internal-only) now generate
  automatically as the last two stages of the research pipeline.
- New client-facing sales asset: `ClientReport` / `ClientReportVersion`
  / `ReportEvent`, generated from a strict allowlist schema
  (`clientReportContentSchema`) that has no field for confidence
  scores, sales strategy, or internal notes — see agent-system.md
  §6a and workflows.md §Client report approval flow.
- Full approval workflow: generate → preview/edit/regenerate →
  approve → publish → private `/report/[token]` URL → revoke, with
  every version kept for audit and every state transition logged to
  the existing `Activity` timeline.
- PDF/print export uses the browser's native print (no new dependency
  — free-first): the public report page has print-optimized styling
  and a "Print / Save as PDF" button; a headless-browser PDF pipeline
  (e.g. Puppeteer) remains a documented future upgrade if a pixel-exact
  export is ever needed (see cost-and-providers.md).
- Minimal, non-invasive view/CTA-click analytics shown on the lead page
  only — never exposed to the prospect.
- **Exit check — verified with one real, non-demo company** (Russ &
  Daughters, a real NYC business, added as a real lead with its real
  public website `russanddaughters.com` — not seeded/fabricated data):
  research produced a real `ResearchReport` + `WebsiteAudit` (65/100,
  real category scores) + evidence with real source URLs; Problem
  Discovery found 3 genuinely evidence-grounded problems (e.g. "orders
  appear to be taken by phone with no automated confirmation...");
  Solution Matching ranked 3 real `Agent` records with honest
  reasoning; Sales Intelligence produced internal-only strategy;
  `[Generate Client Report]` produced a polished client-facing draft
  citing a real approved `CaseStudy` claim; edited it (new version),
  approved it, published it — private URL live and rendering correctly
  **unauthenticated**; confirmed via both the rendered page and the raw
  JSON that no internal field (confidence scores, sales angle, tier,
  objections, internal notes, opportunity score) appears anywhere on
  the client side; clicked the CTA and confirmed it tracked as a real
  `ReportEvent` (view count and CTA click both showed correctly on the
  lead page); revoked the report and confirmed the same token
  immediately 404s, identically to a token that never existed; re-
  published the same version without needing re-approval.
- **Real bugs found and fixed during this verification** (not merely
  "it compiled"): (1) the local model's JSON often didn't match the
  research schema at all — fixed by switching `OllamaProvider` from
  the bare `format: "json"` to passing the actual JSON Schema (via
  zod's native `toJSONSchema()`) for real constrained decoding; (2) a
  5-minute request timeout was too tight for a slower pipeline stage on
  CPU-only inference and silently aborted solution matching — raised to
  12 minutes, appropriate since this runs as a background job, not a
  synchronous wait; (3) Problem Discovery initially mislabeled neutral
  facts as "problems" with 100% confidence — fixed with an explicit
  prompt example distinguishing a fact from a problem; (4) confidence/
  score fields came back on a 0-10-ish scale instead of 0-100 — fixed
  by stating the scale explicitly with examples in every relevant
  prompt; (5) the client-report AI hallucinated a plausible-looking but
  wrong `reportDate` ("2023-12-15") — fixed by never trusting the model
  for objective facts the app already knows (`companyName`/
  `reportDate` are now always server-set, not AI-generated); (6) the
  "Re-publish" action for a revoked report called the same
  `publishClientReport` function, which only accepted `APPROVED` status
  — fixed to also accept `ARCHIVED`, since revoking doesn't invalidate
  a prior approval.

## Phase 5 — Opportunity Engine — done
- `SolutionMatch` and `SalesIntelligence` (the "Sales Strategy Agent" —
  Solution Matching Agent and Sales Strategy Agent were already built
  in Phase 4 as steps of the research pipeline; Phase 5 did not
  duplicate them under new names) already existed. What Phase 5 added:
  the `Opportunity` table, `OpportunityTier` enum, and a **deterministic**
  weighted-score engine (`server/services/opportunity-engine.ts`) —
  never a second AI opinion — computed from data the pipeline already
  produced (`Problem`, `SolutionMatch.matchScore`, `Evidence`,
  `Company`, `Contact`), per the weighted formula in `workflows.md`.
- Configurable weights/tier thresholds via the previously-unused
  `Settings` model (`server/services/settings.ts`), editable from
  Settings → Opportunity scoring weights.
- Runs as a best-effort step at the end of the research pipeline
  (`research.ts`), same idempotent/try-catch pattern as solution
  matching and sales intelligence. Automatically transitions
  `Lead.status` to `OPPORTUNITY` (logging `OPPORTUNITY_IDENTIFIED`)
  unless the lead has already moved further along the pipeline.
- Unified Opportunity page (`/opportunities`) — cross-lead list,
  sortable by score (desc by default), filterable by tier, with an
  expandable row showing the full factor breakdown, primary solution
  reasoning, and sales angle/CTA, linking through to the existing
  per-lead research view for full detail.
- **Exit check:** an Opportunity page shows real problems, a ranked
  primary/secondary solution with reasoning, a sales strategy grounded
  in the research, and a correct weighted score. ✅ verified end-to-end
  against real (non-fabricated) research reports already in the
  database.

## Phase 6 — Outreach — done
- `Outreach` model (one row per Opportunity — the duplicate-outreach-
  prevention mechanism) + `OutreachStatus` (DRAFTING/PENDING_APPROVAL/
  APPROVED/REJECTED/SENT/FAILED). Outreach Agent
  (`server/services/outreach.ts`) grounds every draft in the same
  Problem/Evidence data the research pipeline already produced, citing
  facts by index (validated against the real list, same convention as
  Problem/SolutionMatch index citation elsewhere).
- Banned-phrase filter (`server/services/outreach-quality.ts`) — the
  three exact spec phrases plus other generic AI-sales language, a
  required real-fact citation, and (found during testing) a structural
  check against unfilled placeholders like "[Your Name]" that a model
  can otherwise leave in a real send.
- `EmailProvider` interface + `SmtpProvider` (nodemailer) + factory,
  mirroring the `AIProvider`/`LeadProvider` free-first pattern exactly.
- Approval queue UI at `/outreach` (cross-lead) plus an `OutreachPanel`
  on the per-lead page (draft/edit/regenerate/reject/Approve & Send),
  following the `ClientReport` approval-lifecycle precedent.
- `FollowUp` model + engine (`runDueFollowUps`), Day 3/7/14 default
  sequence (configurable in Settings), `/followups` page, manual stop,
  and automatic stop when a lead's status has moved past outreach
  (real reply-based auto-stop arrives with Phase 7's inbound reply
  classification — this is the honest interim signal available today).
- Daily send limit (shared across initial sends and follow-ups) and
  duplicate-outreach prevention, both Settings-backed, same pattern as
  the Google Places usage cap.
- **Exit check:** ✅ verified end-to-end locally with a real AI-drafted
  email, a real send via a live SMTP test inbox (Nodemailer Ethereal),
  real follow-up scheduling and a real follow-up send, manual stop,
  duplicate-send prevention, and the unconfigured-SMTP path cleanly
  blocking rather than faking a send.

## Phase 7 — Conversation Intelligence — done
- `Conversation`/`Message` models (`server/services/conversations.ts`).
  `EmailInboxProvider` interface + `ImapInboxProvider` (imapflow +
  mailparser), mirroring the free-first `EmailProvider` pattern —
  falls back to `SMTP_*` env vars when `IMAP_*` aren't set separately,
  since it's usually the same mailbox. No background job runner exists
  yet, so inbox checking is manually triggered (same pattern as the
  Phase 6 follow-up engine) via `/api/conversations/check-inbox` or the
  "Check inbox now" button on `/conversations`.
- Reply intent/sentiment classification (`conversation.classify`) and
  an AI-drafted recommended response (`conversation.respond`) — never
  auto-sent; a human always approves via `/conversations` or the
  message's Approve & Send action, which reuses the same banned-
  phrase/placeholder quality gate Outreach uses.
- Escalation rules (Settings-backed, configurable): confidence below
  threshold, intent PRICE, or a legal-topic keyword match. Found in
  testing: the classifier alone occasionally missed a pricing question
  mixed into an otherwise-positive reply, so PRICE escalation also has
  a deterministic keyword backstop rather than trusting the model
  alone for something this consequential.
- UNSUBSCRIBE is enforced at the send layer, not just recorded:
  `hasUnsubscribed(companyId)` is checked before every future
  Outreach/FollowUp send (wired into `outreach.ts`), and an inbound
  reply of any kind immediately stops that Outreach's remaining
  follow-ups — this is the real reply-based stop Phase 6 could only
  approximate via lead-status heuristics.
- **Exit check:** ✅ verified end-to-end locally with real inbound
  replies (sent and received via a live IMAP/SMTP test mailbox, not
  simulated in-process): a pricing-question reply correctly classified
  as PRICE and escalated, an interested reply classified and drafted a
  response that was then approved and actually sent, and an
  unsubscribe reply correctly stopped all remaining follow-ups and
  blocked further sends to that company.

## Phase 8 — Website Sales Engine — done
- `WebsiteConcept` table + `WebsiteOpportunityTier` (NONE/LOW/MEDIUM/
  HIGH) on Lead — deterministic, not AI-guessed: no website on file (or
  one that couldn't be reached/scored) is always HIGH; otherwise
  derived from the most recent `WebsiteAudit.overallScore`. Computed by
  `computeWebsiteOpportunity()`, called from the research pipeline
  right after the website-audit step so it's always in sync with real
  data.
- Website Concept Generator (`website-concept.ts`): grounded only in a
  company's real research report / stored description — refuses to
  generate (fails honestly with a clear message) if neither exists,
  rather than producing generic filler. AI task `website.concept`.
  Produces a headline, subheadline, 3-7 concrete section ideas,
  a style direction + color palette, a redesign/new-site pitch for
  outreach, and `groundedFacts` pointing back to the specific inputs it
  used.
- Same async-job shape as Research (`after()`-wrapped, row created
  synchronously with `GENERATING` status so the UI can poll).
- Private, unauthenticated preview delivery at
  `/preview/website/[token]` (unguessable `previewToken`, same
  capability-URL pattern as the Phase 4 client report at
  `/report/[token]`) — no auth wall, since this is what gets sent to
  the prospect.
- Redesign pitch integrated into Outreach: `generateOutreachDraft()`
  looks up the latest READY concept for the company and, if present,
  gives the AI its exact preview URL to optionally reference verbatim
  (never allowed to alter or invent the URL).
- Found in testing: the concept generator produced a literal
  `"[Your Name]"` placeholder in a redesign pitch on the very first
  real generation — fixed with the same structural placeholder gate
  outreach already uses (`hasPlaceholderText()`, extracted from
  `outreach-quality.ts` so both features share one check), not just a
  prompt instruction. A concept that fails the gate is marked FAILED
  with a clear message rather than ever being saved as READY.
- Leads table/filters and the lead detail page both surface
  `websiteOpportunityTier`; a new `/website-concepts` list page shows
  every generated concept across all leads with its preview link.
- **Exit check:** ✅ verified end-to-end locally with real Ollama
  generation (not simulated): a lead created with no website on file
  and then researched came out with `websiteOpportunityTier = HIGH`,
  and generating a concept for it produced a real, grounded concept
  (headline, sections, redesign pitch, grounded facts tied to its
  actual research) viewable at its private `/preview/website/[token]`
  URL. Migration applied and feature deployed live to production
  (leads table shows the new column/filter; `/website-concepts` shows
  an honest empty state until a concept is actually generated there).

## Phase 9 — n8n — done
- `Integration` (type N8N) is now actually written to, not just
  schema-only: `checkN8nConnection()`
  (`server/services/n8n-integration.ts`) does a real reachability
  request against `N8N_BASE_URL` (not a specific webhook — those 404/500
  depending on activation/payload, which isn't the same as
  "unreachable") and persists status + `lastCheckedAt`. Verified live
  against the real n8n instance (`abdurrafaykhann04.app.n8n.cloud`):
  the `/n8n` page's "Check Connection" button flipped the DB row from
  `NOT_CONFIGURED` to `CONFIGURED` with a real timestamp.
- Signed webhook contract, both directions, per `workflows.md` §n8n
  integration boundary:
  - **App → n8n**: `triggerN8nWorkflow()` (`n8n-trigger.ts`) POSTs to
    `{N8N_BASE_URL}/webhook/{path}` with the shared secret and a
    `callbackUrl`. A 404 (workflow not built in n8n yet) is treated as
    "not wired up", not an error — falls back to the in-process
    executor rather than getting stuck.
  - **n8n → App**: `POST /api/workflows/[id]/callback`
    (`workflowRunCallbackSchema`), guarded by the same
    `verifyN8nWebhookSecret()` the existing lead-discovery callbacks
    use. Verified live: a signed POST updated a real `WorkflowRun` row
    (status/stage/progress/`n8nExecutionId`), and the same request
    without the secret header was correctly rejected with 401.
- `research.ts`'s `startResearch`/`retryResearch` are the first
  migrated caller (webhook path `research`) — same public interface
  either way. Verified live: with `N8N_BASE_URL` configured but no
  `research` workflow built in n8n yet, a real research job correctly
  attempted the n8n trigger (404), silently fell back, and ran the
  full in-process pipeline through to completion exactly as before —
  proving the fallback doesn't regress Phases 1-8.
- Workflow monitoring UI: `/workflows` lists every `WorkflowRun` across
  every lead/type with status/stage/progress and whether it ran
  in-process or via n8n; `/n8n` shows connection status + the
  webhook-path-to-status mapping (`lead-discovery` already wired in
  n8n from an earlier phase; `research` app-ready, not yet built in
  n8n).
- **What's not done in this phase:** the actual `research` workflow
  node-graph in the n8n editor — the app-side contract is real and
  tested end-to-end (trigger, signed callback, fallback), but no n8n
  workflow yet exists to receive it. Building that graph needs n8n-side
  tool access this session didn't have (an MCP connector misconfigured
  with a typo'd URL); the contract it needs to implement is fully
  documented in `workflows.md` §n8n integration boundary.
- Only Research was migrated to the trigger/fallback pattern this
  phase — Outreach approval-triggered sending, follow-ups, and email
  monitoring remain in-process only for now; the same
  `triggerN8nWorkflow()`/callback contract generalizes to them without
  further schema changes whenever that's prioritized.
- **Exit check:** app-side contract (trigger with correct fallback,
  signed callback with correct WorkflowRun status transitions,
  Integration reachability) verified end-to-end against the real n8n
  instance and a real research job. A true live n8n-workflow execution
  (n8n itself running the research steps) is not yet verified, since no
  `research` workflow has been built in the n8n editor — see above.
## Phase 10 — Analytics — done
- `server/services/analytics.ts`: funnel counts (per `LeadStatus`),
  reply/meeting/close rates, agent performance (recommendation count +
  avg match score + wins, from real `SolutionMatch`/`Opportunity`
  data), campaign and industry breakdowns — every number a direct
  query against existing tables, nothing estimated.
- Revenue/ROI shown honestly rather than fabricated: `Company.
  estimatedRevenue` is free-text and essentially never populated, so
  revenue only counts when a Won lead's company actually has a
  parseable value on file; cost/ROI has no underlying data anywhere in
  the schema (no ad-spend or per-lead-cost tracking), so that section
  says so explicitly instead of inventing a number.
- `/analytics` page renders all of the above with simple CSS bar
  charts (no new chart dependency added).
- **Exit check:** ✅ verified live in production — Overview's "Total
  leads" (52) matched a direct `db.lead.count()`; Analytics' funnel
  counts summed correctly against the same Lead rows.

## Post-Phase-10 site-wide audit (2026-08-29)
Per explicit instruction to proceed through all phases autonomously and
then audit the live site, several nav pages were found still stubbed
despite being labeled as built in earlier phases (Pipeline "Phase 2",
Activity "Phase 2", Meetings "Phase 7") — these were gaps, not
Phase 10 scope, but fixed in the same pass:
- **Pipeline** (`/pipeline`) — drag-and-drop Kanban across
  `LEAD_STATUS_ORDER`, dropping a card calls the existing
  `PATCH /api/leads/[id]` status-update route (no new endpoint needed).
- **Activity** (`/activity`) — global, filterable, cursor-paginated
  feed over every `Activity` row (`listActivityFeed()`), not just a
  per-company timeline.
- **Overview** (`/overview`) — the "Daily AI Briefing" from
  `workflows.md` §Daily AI Briefing, finally built: total/active-
  pipeline counts, new-opportunities and positive-replies (7d),
  today's priorities (pending outreach approvals, escalated
  conversations, follow-ups due today, meetings today), and the
  highest-scored real Opportunity with its actual sales-angle/problem
  reasoning.
- **Meetings** (`/meetings`) — real Cal.com integration (the user's
  actual booking link), free-first (no paid calendar API): a signed
  webhook receiver (`/api/integrations/cal/webhook`, HMAC-SHA256 via
  `CAL_COM_WEBHOOK_SECRET`, matches Cal.com's own signing scheme) that
  creates/cancels real `Meeting` rows and matches them to a real
  Contact by email — never fuzzy-matched, never fabricated as "synced"
  when it's actually manual. A manual "log a meeting" flow covers
  bookings made outside the webhook. Verified end-to-end locally with a
  real HMAC-signed test payload (correctly matched a real contact,
  advanced the lead to MEETING) and a real unsigned request (correctly
  rejected 401). The same real booking link now also fills the
  previously-placeholder `CLIENT_REPORT_CTA_URL` (was `example.com`).
- **AI provider reliability** — found via the new Workflows monitoring
  page: Groq's free tier (8000 TPM) was genuinely rate-limiting
  research runs in production, and every AI call failed outright on
  the first 429 with no retry. Added `fetchWithRetry()` (bounded
  backoff honoring `Retry-After`/Groq's "try again in Xs" hint) to all
  three cloud providers — the "retry with backoff" requirement
  `workflows.md` §Error handling already specified but had never
  actually been implemented.

## Cross-cutting, addressed as encountered (not a separate phase)
- **Global search (§31) — done.** `server/services/search.ts`: bounded
  substring search across Leads (by company name/domain/contact
  name/email), Agents, Case Studies, and Campaigns — each result links
  straight to the real record (Agents/Case Studies link to their list
  page since neither has a per-item detail route). Lives in the Topbar
  (`components/dashboard/global-search.tsx`), debounced, grouped by
  type. Verified live: searching "Russ" correctly matched and
  navigated to the real Russ & Daughters lead.
- **AI Command Center (§32) — done.** A free-text instruction is
  parsed by AI into one of exactly two real, already-existing bulk
  actions (Research, Qualify) plus a Lead filter — never a fabricated
  new capability; "unsupported" is a first-class, expected result for
  anything else (verified live: "send an email to every lead" was
  correctly rejected as unsupported, not forced onto Research/Qualify).
  Critically, nothing executes on the AI's parse alone — it always
  shows the exact matching leads first and requires a manual confirm
  click (`/api/command` previews, `/api/command/execute` runs), the
  same human-in-the-loop pattern used everywhere else in this app.
  Found in testing: the local Ollama model sometimes left a mentioned
  filter (e.g. "no website") as null instead of `false` — a real
  small-model accuracy limitation, not a code bug — which is exactly
  why the preview-before-execute step exists; it caught this and
  showed the true (correct) match list before anything ran. Lives as a
  card on `/overview`.
- Daily Briefing (§33) — done, see Overview above.

## Environment & config requirements (surfaced in Settings, not hidden)

`DATABASE_URL`, `NEXTAUTH_SECRET`, at least one AI provider key
(`OPENAI_API_KEY` or `ANTHROPIC_API_KEY`), SMTP credentials (Phase 6),
`N8N_WEBHOOK_SECRET` + `N8N_BASE_URL` (Phase 9), object storage
credentials (Phase 4/8), calendar provider credentials (Phase 7/CRM
meetings). Anything missing shows as "Not configured" in Settings and
the dependent feature is visibly gated, never faked.
