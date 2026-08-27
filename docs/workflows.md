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

## n8n integration boundary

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

## Error handling

Every workflow step: retry with backoff (bounded, configurable count),
timeout, explicit `FAILED` state with `errorMessage`, manual retry
button in the UI. One lead's failure never blocks the rest of a
campaign — failures are isolated per-entity.

## Human-in-the-loop levels

See `agent-system.md` §Escalation & autonomy levels — this is the
mechanism that lets initial "human approves everything" progress toward
higher autonomy without an architecture change.

## Daily AI Briefing

Computed each morning from current data (counts of new opportunities,
pending approvals, positive replies, follow-ups due, meetings today) and
a highlighted top opportunity with its reasoning — a read/query feature,
not a stored artifact, so it's always current.
