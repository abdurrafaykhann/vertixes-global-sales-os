# Implementation Plan — Vertixes Global AI Sales & Agency OS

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

## Phase 5 — Opportunity Engine
- `SolutionMatch`, `SalesStrategy`, `Opportunity` tables.
- Solution Matching Agent (against live Agent inventory), Sales
  Strategy Agent, Opportunity scoring per the weighted formula in
  `workflows.md`.
- Unified Opportunity page (§13).
- **Exit check:** an Opportunity page shows real problems, a ranked
  primary/secondary solution with reasoning, a sales strategy grounded
  in the research, and a correct weighted score.

## Phase 6 — Outreach
- `Outreach` table, Outreach Agent, banned-phrase filter, Approval queue
  UI (§16), `EmailProvider` interface + SMTP adapter, `FollowUp` table +
  engine.
- Daily sending limits + duplicate-outreach prevention (§26).
- **Exit check:** a draft reaches Pending Approval, edit/regenerate/
  reject/approve all work, approved send actually delivers via the
  configured SMTP (or is clearly blocked if unconfigured), follow-ups
  schedule and stop correctly on reply/unsubscribe.

## Phase 7 — Conversation Intelligence
- `Conversation`, `Message` tables, inbound email monitoring hook,
  reply intent/sentiment classification, AI Sales Agent draft replies,
  escalation threshold enforcement, audit logging.
- **Exit check:** a simulated inbound reply is classified correctly,
  produces a recommended response, and low-confidence/pricing/legal
  topics are escalated rather than auto-sent.

## Phase 8 — Website Sales Engine
- `WebsiteConcept` table, Website Concept Generator, private preview
  URL delivery, redesign pitch integrated into Outreach/Opportunity.
- **Exit check:** a lead with no website gets a HIGH website
  opportunity flag and a real generated concept using its actual
  business info, viewable at a preview URL.

## Phase 9 — n8n
- `WorkflowRun`, `Integration` (N8N) wiring, signed webhook contract per
  `workflows.md` §n8n integration boundary, workflow monitoring UI.
- Migrate the synchronous Phase 4–8 service calls to be n8n-triggerable
  without changing their public interface.
- **Exit check:** at least one workflow (e.g. research) can run via an
  n8n webhook end-to-end with correct WorkflowRun status transitions.

## Phase 10 — Analytics
- Funnel/reply-rate/meeting-rate/close-rate charts, agent performance
  breakdown (§35), campaign/industry/agent revenue analytics, ROI/cost
  metrics.
- **Exit check:** analytics numbers reconcile against raw CRM data for
  a known demo dataset.

## Cross-cutting, addressed as encountered (not a separate phase)
- Global search (§31) — added once ≥3 entity types exist to search (by
  Phase 4–5).
- AI Command Center (§32) — added once enough underlying actions exist
  to be worth commanding (Phase 5+).
- Daily Briefing (§33) — trivial once Phase 2/5/6 data exists; add then.

## Environment & config requirements (surfaced in Settings, not hidden)

`DATABASE_URL`, `NEXTAUTH_SECRET`, at least one AI provider key
(`OPENAI_API_KEY` or `ANTHROPIC_API_KEY`), SMTP credentials (Phase 6),
`N8N_WEBHOOK_SECRET` + `N8N_BASE_URL` (Phase 9), object storage
credentials (Phase 4/8), calendar provider credentials (Phase 7/CRM
meetings). Anything missing shows as "Not configured" in Settings and
the dependent feature is visibly gated, never faked.
