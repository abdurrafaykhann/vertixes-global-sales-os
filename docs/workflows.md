# Workflows — Vertixes Global AI Sales & Agency OS

## CRM pipeline (canonical status list)

```
New Lead → Qualified → Researching → Opportunity → Outreach → Replied
  → Qualified Conversation → Meeting → Proposal → Negotiation → Won / Lost
```

Every `Lead`/`Opportunity` carries this status; every transition writes
an `Activity` row so the CRM timeline is always derivable from the audit
trail, never hand-maintained separately.

## End-to-end pipeline

```
Campaign created
  → Lead Discovery (LeadProvider) → Lead rows created
  → Business Research Agent → ResearchReport + Evidence
  → Website Audit Engine (or Website Concept Generator if no site)
  → Problem Discovery Agent → Problem rows (confidence-gated)
  → Solution Matching Agent → SolutionMatch rows (against Agent inventory)
  → Sales Strategy Agent → SalesStrategy
  → Opportunity Engine → Opportunity (scored, tiered)
  → Outreach Agent → Outreach draft → PENDING_APPROVAL
  → [human] Approve & Send → EmailProvider sends → Activity: OUTREACH_SENT
  → Email Monitoring (n8n) → inbound reply → Message
  → Reply Classification → intent/sentiment on Message
  → AI Sales Agent → recommended response (auto-send only if autonomy level allows)
  → Follow-Up Engine → scheduled FollowUps (stopped on reply/unsubscribe/meeting/manual)
  → Meeting booked → Calendar provider → Meeting row
  → Proposal generated → sent → Won/Lost
```

Each arrow is a `WorkflowRun` with status `QUEUED`/`RUNNING`/`COMPLETED`/
`FAILED`/`WAITING_APPROVAL`/`CANCELLED`, shown live in the UI (§Activity
Center / per-lead progress, e.g. "✓ Website scanned → ✓ Business info →
✓ Technology → ✓ Problems identified → ● Matching solutions...").

## Reply intent classification

`INTERESTED`, `NOT_INTERESTED`, `QUESTION`, `PRICE`, `REQUEST_DEMO`,
`REQUEST_CASE_STUDY`, `REQUEST_MEETING`, `LATER`, `UNSUBSCRIBE`,
`UNKNOWN`. `UNSUBSCRIBE` immediately stops all FollowUps for that
Opportunity and is enforced at the send layer (never re-contacted).

## Follow-up sequencing (default, campaign-configurable)

```
Day 0  → Initial outreach
Day 3  → Follow-up
Day 7  → Value-add follow-up
Day 14 → Final follow-up
```

Stops immediately on: reply received, explicit "no", unsubscribe,
meeting booked, or manual stop.

## Outreach quality rules

Banned generic phrases (hard filter before a draft reaches approval):
"Dear Sir/Madam", "Hope you're doing well", "I came across your amazing
company", and template-sounding AI sales language generally. Every
message must reference at least one concrete fact from the
`ResearchReport`/`Problem`/`Evidence` it was generated from.

## Prioritization Engine — Opportunity Score

Default weights (editable in Settings, persisted so history stays
comparable across re-weightings):

| Factor | Weight |
|---|---|
| Business Fit | 20% |
| Problem Severity | 20% |
| Solution Fit | 20% |
| Budget Potential | 15% |
| Evidence Confidence | 15% |
| Contactability | 10% |

Tiers: `LOW` (0–39), `MEDIUM` (40–64), `HIGH` (65–84), `VERY HIGH`
(85–100) — thresholds also editable in Settings.

## Lead ingestion pipeline — implemented (Phase 4)

Every prospect enters the CRM through exactly one function —
`ingestLead()` in `server/services/lead-ingestion.ts` — regardless of
source:

```
Automated:  n8n discovery result → ingestLead() → Normalize → Dedupe → PostgreSQL
CSV:        CSV row (mapped)     → ingestLead() → Normalize → Dedupe → PostgreSQL
Manual:     "Add Lead" form      → ingestLead() → Normalize → Dedupe → PostgreSQL
```

There is no separate CSV-lead model or CSV-specific CRM logic — a row
imported from a spreadsheet becomes an ordinary `Company`/`Contact`/
`Lead`, indistinguishable in the pipeline from a lead added any other
way, and immediately eligible for the same Research → Website Audit →
Problem Discovery → Solution Matching → Internal Report → Client Report
→ Outreach flow documented above.

**Normalization** (`lib/normalize.ts`): domains are lowercased,
stripped of protocol and a leading `www.`, so `https://www.example.com/`,
`www.example.com`, and `example.com` all resolve to the same key.
Emails are lowercased. Text fields are stripped of control characters
and defused against CSV/formula injection (a leading `=`, `+`, `-`, or
`@` gets a neutralizing `'` prefix) before ever being stored — relevant
if this data is ever exported back out to a spreadsheet later.

**Deduplication**: `ingestLead()` looks for an existing `Company` by
normalized domain first, falling back to an exact (case-insensitive)
name match; contacts are matched by normalized email. A match never
creates a duplicate `Company`/`Contact` — `duplicateStrategy` only
controls whether the existing record's *blank* fields get filled in
("update") or left untouched ("skip", the default). A `Lead` is always
ensured to exist for the (company, campaign) pair, so re-running the
same import is a safe no-op rather than an error, and a genuinely new
context (e.g. an existing company reached via a new campaign) still
gets its own `Lead` row.

**Batch performance**: a single `ingestLead()` call (manual "Add Lead")
looks existing companies/contacts up directly in the database. A CSV
import instead calls `buildLeadIngestionIndex()` once up front to load
every company/contact into an in-memory map, then passes that index
through every row — avoiding an O(rows × companies) full-table scan on
a large file. The index is updated in place as new rows create
companies, so two rows for the same new company within one file still
dedupe against each other.

**CSV import flow**
(`server/services/csv-import.ts` + `import-batches.ts`,
`app/(dashboard)/leads/import/`):

```
Upload (.csv only, ≤8MB, ≤5000 rows)
  → Preview (headers + sample rows + auto-suggested column mapping)
  → Column Mapping (user-correctable; suggestion is alias-based, never
    assumes a standard header set)
  → Validate & Check Duplicates (analyzeImport() — read-only, no writes;
    reports new/existing/invalid counts and per-row detail)
  → Confirm (batch name, optional campaign assignment, duplicate
    strategy)
  → ImportBatch created (QUEUED) → POST returns immediately
  → runImportBatch() (fire-and-forget, same pattern as research):
    VALIDATING → IMPORTING (progress updated every 10 rows) → COMPLETED,
    calling ingestLead() per valid row, collecting an errorReport for
    invalid ones
  → Results (imported / updated / duplicates skipped / invalid / total)
```

The actual import step **re-runs validation and dedup against fresh
data** rather than trusting the client-cached analysis from the
preview step, since the database may have changed in between.

**Security**: only `.csv` files are accepted (checked by extension and
size); nothing is ever `eval`'d or interpreted as a formula — CSV
content is only ever read as plain text fields. The raw uploaded text
is stored on `ImportBatch.rawCsv` for later inspection but only
reachable through the authenticated batch API, never a public URL.

## Research job architecture — implemented (Phase 4)

`WorkflowRun` (workflowType `COMPANY_RESEARCH`) is the first concrete
use of the generic job-tracking model: `QUEUED → RUNNING → COMPLETED |
FAILED | CANCELLED`, with `currentStage` (a short human-readable
string) and `progress` (0–100) updated as the pipeline advances:

```
QUEUED (0)
→ RUNNING "Fetching website" (10)
→ RUNNING "Website analyzed" (30)
→ RUNNING "Business information collected" (45)
→ RUNNING "AI analysis" (65)
→ RUNNING "Evidence collected" (78)
→ RUNNING "Identifying problems" (90)
→ COMPLETED "Research complete" (100)
```

Today, `POST /api/research` creates the `WorkflowRun` row and kicks off
`runResearchPipeline()` **detached** (not awaited) in the same Node
process — the API responds immediately (202) with the job so the
frontend can poll `GET /api/research/[jobId]` rather than blocking.
This is intentionally the same contract n8n will use later: create the
job row → do the work → update the row → (later) call back. Swapping
the in-process executor for an n8n workflow means n8n calls
`POST /api/research` the same way, and the app's own executor is
replaced by n8n polling/pushing status into the same `WorkflowRun`
fields — no schema or API-shape change required.

**n8n contract — implemented (Phase 9), workflow not yet built in n8n:**
- **Trigger:** `startResearch`/`retryResearch` call
  `triggerN8nWorkflow("research", jobId, {companyId, website, leadId})`
  when `N8N_BASE_URL` is set. As of this phase no `research` workflow
  has been built in the n8n editor yet, so this call currently 404s and
  the code falls back to the in-process pipeline below — the wiring is
  real and tested (see §n8n integration boundary), only the n8n-side
  workflow itself is still to be built.
- **Input:** the trigger payload above, plus `jobId` and `callbackUrl`.
- **Output:** job status/progress updates via `POST
  /api/workflows/[jobId]/callback` (same fields this doc lists above),
  plus the final `ResearchReport` / `Evidence` / `Problem` rows written
  directly to Postgres — n8n never becomes the source of truth for
  business data, only the executor.

**Failure handling:** each pipeline stage that writes data (website
audit, research report + evidence) commits as it completes, so a later
failure (e.g. the problem-discovery AI call erroring) leaves the
already-saved research visible rather than discarding it — the job is
marked `FAILED` with a real `errorMessage`, and `POST
/api/research/[jobId]/retry` creates a fresh job (with `retryCount`
incremented) rather than mutating the failed one, preserving history.

## Client report approval flow — implemented (Phase 4 — Reports)

```
Research completed
  → SolutionMatch + SalesIntelligence generated (end of research pipeline, internal-only)
  → [Generate Client Report] (manual, from the lead page)
  → ClientReport created, status GENERATING
  → AI drafts ClientReportVersion 1 from the sanitized allowlist input
  → status PENDING_APPROVAL
  → [Preview] / [Edit] (creates a new version, back to PENDING_APPROVAL)
    / [Regenerate] (new version, back to PENDING_APPROVAL)
  → [Approve] → status APPROVED (approvedById, approvedAt recorded)
  → [Publish] → status PUBLISHED, publicToken generated if not already
    set, publishedVersionId = the version just approved
  → private report live at /report/[publicToken]
  → [Revoke] → status ARCHIVED — the public route stops serving it
    immediately (it checks status === PUBLISHED, not just token
    existence), even though the token itself isn't invalidated —
    [Re-publish] can bring the same token back later
```

The client report is **never** auto-published after generation — it
always stops at `PENDING_APPROVAL` for a human to review. Editing or
regenerating an already-approved or published report resets it to
`PENDING_APPROVAL` (clearing `approvedById`/`approvedAt`) so a changed
report can't accidentally be treated as still-approved; the
already-published version keeps serving publicly until the edited one
is separately approved and published.

**Report URL security:** `publicToken` is a 24-byte
`crypto.randomBytes` value (base64url-encoded, ~32 chars, no sequential
ID exposed) — see `server/services/report-tokens.ts`. The public route
(`/report/[token]`) requires no account and does a single lookup by
token + `status === PUBLISHED`; an invalid, revoked, or not-yet-
published token all return the same 404, so a revoked link can't be
distinguished from one that never existed.

**Analytics:** every public view and CTA click writes a minimal
`ReportEvent` (type + timestamp only — no IP, no user-agent). Shown
internally on the lead page (view count, CTA click count, last viewed)
— never exposed to the prospect.

## n8n integration boundary — implemented (Phase 9)

n8n owns *scheduling and external-service orchestration* for:
lead discovery, research, website analysis, problem detection, solution
matching, outreach generation, approval-triggered sending, email
monitoring, reply classification, AI sales response, follow-ups, meeting
booking, CRM updates, website concept generation.

Contract: n8n calls the app's `/api/*` routes with a signed webhook
secret; the app never calls into n8n's internal REST API directly from
the frontend. A `WorkflowRun` row is created by the app *before*
triggering n8n, and n8n reports back status/results to a
`/api/workflows/[id]/callback` route. If n8n is not configured, the
same steps can run synchronously in-process (useful for Phases 1–8
before n8n is wired up in Phase 9) — the service layer is written
against the same interface either way.

**App → n8n (trigger):** `triggerN8nWorkflow(webhookPath, jobId,
payload)` (`server/services/n8n-trigger.ts`) POSTs to
`{N8N_BASE_URL}/webhook/{webhookPath}` with the shared secret in an
`x-vertixes-webhook-secret` header, `jobId`, and a `callbackUrl`
pointing back at `/api/workflows/{jobId}/callback`. Returns `false`
(no throw) on a 404 — "n8n is configured but this particular workflow
isn't built there yet" — so the caller falls back to the existing
in-process executor rather than getting stuck; a real network failure
or non-2xx/non-404 response throws, since that means n8n itself is
having trouble. `research.ts`'s `startResearch`/`retryResearch` are the
first caller (webhook path `research`) — same public interface either
way, per the doc above.

**n8n → App (callback):** `POST /api/workflows/[id]/callback`
(`workflowRunCallbackSchema` in `lib/validation/workflow-runs.ts`),
guarded by `verifyN8nWebhookSecret()` (same secret, `x-vertixes-
webhook-secret` or `Authorization: Bearer`). Accepts partial
`{status, currentStage, progress, errorMessage, n8nExecutionId}` and
applies it via `applyWorkflowRunCallback()` — which also re-applies the
same side effects the in-process executor would (e.g. for
`COMPANY_RESEARCH`, syncing `Lead.researchStatus` and logging the
`RESEARCH_COMPLETED`/`RESEARCH_FAILED` Activity), so a job driven by
n8n looks identical in the CRM to one run in-process. n8n itself still
writes the actual business data (`ResearchReport`/`Evidence`/`Problem`,
etc.) directly to Postgres — this route only ever touches the
`WorkflowRun` row's own tracking fields plus that small set of synced
side effects, never the business tables.

**Integration status:** `checkN8nConnection()`
(`server/services/n8n-integration.ts`) does a real reachability check
(HTTP request to `N8N_BASE_URL` itself, not any specific webhook) and
persists it onto the `Integration` (type `N8N`) row — the first actual
write to that table, previously schema-only. `/n8n` (dashboard page)
shows connection status with a manual "Check Connection" button, plus
the webhook-path-to-status mapping (`N8N_WORKFLOW_WEBHOOKS`). `/workflows`
shows every `WorkflowRun` across every lead/type with its status,
stage, progress, and whether it was run in-process or by n8n
(`n8nExecutionId` present).

## Error handling

Every workflow step: retry with backoff (bounded, configurable count),
timeout, explicit `FAILED` state with `errorMessage`, manual retry
button in the UI. One lead's failure never blocks the rest of a
campaign — failures are isolated per-entity.

**AI provider calls specifically** — implemented via `fetchWithRetry()`
in `server/providers/ai-provider.ts`, used by the Groq/OpenAI/Anthropic
providers. Found in production: Groq's free tier (8000 TPM) genuinely
gets rate-limited under normal use, and every AI call was failing
outright on the first 429 rather than retrying. Now retries up to 3
times on 429/5xx, honoring the vendor's `Retry-After` header or a
"try again in Xs" hint in the error body when present, exponential
backoff otherwise (capped at 10s/attempt) — never retries a real 4xx
request error.

## Human-in-the-loop levels

See `agent-system.md` §Escalation & autonomy levels — this is the
mechanism that lets initial "human approves everything" progress toward
higher autonomy without an architecture change.

## Daily AI Briefing

Computed each morning from current data (counts of new opportunities,
pending approvals, positive replies, follow-ups due, meetings today) and
a highlighted top opportunity with its reasoning — a read/query feature,
not a stored artifact, so it's always current.
