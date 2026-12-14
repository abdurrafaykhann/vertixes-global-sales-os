# Vertixes AI Sales & Agency OS

Built by **Abdul Rafay Khan**, AI Engineer: [portfolio](https://abdul-rafay-khan-portfolio.khann-rafay04.workers.dev) · [case study](https://abdul-rafay-khan-portfolio.khann-rafay04.workers.dev/work/vertixes-sales-os)

A B2B sales operating system for an AI-automation agency: it discovers local businesses, researches their websites, scores the opportunity, drafts evidence-grounded outreach for **human approval**, reads and classifies replies, and tracks everything in a CRM.

> **Status: a portfolio project, feature-complete through its thirteenth milestone.** The core pipeline works end to end. [What works today](#what-works-today) and [known gaps](#known-gaps) below are deliberately candid.

**See it running**

- **Live sample-data demo:** https://vertixes-global-demo.vercel.app (read-only visitor login: `demo@vertixesglobal.com` / `Demo-e649e15d79a3a6`). Every company and person in it is fictional, and the demo cannot send email.
- **Tour of every screen:** https://vertixes-landing.vercel.app (source in [`landing/`](landing/README.md)).

## What it does

```
Discover → Research → Score → Draft → Human approval → Send → Classify replies → Follow up → CRM
```

- **Discovery:** manual entry, CSV import wizard (column mapping, duplicate detection, formula-injection neutralisation), campaign discovery as a durable workflow (free OpenStreetMap by default, Google Places when configured; every provider-supplied value keeps its source link), and **Enrich**: reads the company's own website (homepage plus a few contact pages, honouring robots.txt) for emails, phones and social links, records each with the page it came from, and checks emails for role accounts and MX. Nothing is guessed or pattern-built; a value not found is recorded as "looked, not found".
- **Inbox:** every message arriving in your sending mailboxes is stored (replies, bounces, auto-replies and mail we can't place), read by UID against a per-mailbox cursor, so mail you've already opened is never missed. The app **only reads**: it never marks mail read, moves or deletes anything. Replies are threaded by `In-Reply-To`/`References` against the Message-ID of the email we sent (so a colleague or alias answering still lands on the right thread), with the sender address only as a labelled fallback. Delivery-failure reports are recognised: a **permanent** bounce for an address we emailed puts it on the do-not-contact list and stops follow-ups, a temporary or unclear one changes nothing, and a bounce that can't be tied to something we sent can never suppress an address. Out-of-office replies are shown but aren't treated as replies. Unplaced mail waits in an **Unmatched** queue where you attach it to a lead or ignore it (ignoring wipes its text). Stored message bodies are capped at 20,000 characters. Because the sending mailbox may also receive unrelated mail, those messages are kept in the database until you ignore them.
- **Reply intelligence:** replies are classified (12 intents; bounces and auto-replies are recognised by the inbox from message structure). Rules that never rely on the model run beside it: a request to stop is **always honoured** (suppressed, follow-ups stopped, never answered), pricing and legal topics are always escalated to a person (matched as whole words, ignoring quoted text), and a legal threat that arrives with a request to stop is both honoured and shown to you. A referral that includes an address adds an **unverified** contact marked "stated in a reply" with who referred them (only addresses literally in the reply, never a guessed name; nothing is sent to them). Meeting and demo requests get your real booking link in the draft. Every draft you send, edit or dismiss is recorded as feedback. A labelled **golden set** (`src/server/services/evals/golden-replies.ts`) measures the classifier: `npm run eval:classifier` runs it against your live model and stores the result (not part of CI), and the deterministic rules are tested against it on every change.
- **Follow-ups:** scheduled automatically when a first email goes out (campaign sequences, or the global Day 3/7/14). Each is drafted about a day ahead into a **review queue** and sent only after a person approves that exact text, inside the sending window (default window editable on the Follow-ups page), through SendGate. They stop on their own when the person replies, unsubscribes, the email bounces, a meeting is booked or the lead moves on. A failed send is retried with backoff (15 minutes, 1 hour, 4 hours) up to three attempts; a permanent refusal fails at once; "no inbox available" just waits. A 14-day agenda shows what goes out and what needs your review first.
- **Sales CRM:** the lead list is **cursor-paginated** (each page costs the same however deep, and leads added or removed while you page can never cause a repeat or a skip; measured at about 15-30 ms a page over 10,000 leads). Saved views (private or shared), lead owners with bulk assign, tasks (with a "mine / overdue / everyone's / done" page) and notes on each lead, and **deals** with a stage history so time-in-stage and win rate come from stored facts. **Duplicate detection** is exact (same website domain or same normalised name, never a fuzzy guess). **Merging** two companies moves every contact, lead, email, note and task across in one transaction, discovers the tables that reference a company from the schema (so a new table is covered automatically, with a test that makes you review it), fills only blank fields, and can be **undone** from the merge history. Not done: a partial unique index on `Lead(companyId)` where the campaign is empty, because enforcing it on an existing database would fail if duplicates already exist; use the duplicates page to clean up first.
- **Research:** a 3-stage, checkpointed pipeline: real website audit, business research, problem discovery with linked evidence, solution matching, sales intelligence. Unknowns are reported as unknown, not guessed.
- **Scoring:** a deterministic, explainable opportunity score with a stored weights snapshot.
- **Outreach:** strategist → three variants → quality check → **a person approves every initial email**. Banned-phrase and placeholder gates run at approval time.
- **Outreach campaigns:** an audience (with a preview that says who is left out and why), a sequence of steps, sending days/hours in the campaign's time zone, a daily cap, pause/resume, and a global **kill switch**. The first email is always reviewed per message. Follow-ups are either drafted ahead into a **review queue** (sent only after a person approves that exact text) or **pre-approved wording** (variable-only substitution of `{{firstName}}`/`{{companyName}}` from real data, approved once; editing the wording voids the approval). There is no mode that sends unreviewed AI-written text.
- **Replies:** IMAP inbox polling, a 12-intent classifier, drafted responses, deterministic escalation for pricing/legal topics, and unsubscribe enforcement at the send layer.
- **CRM:** table + drag-and-drop Kanban, activity timeline, Cal.com meeting sync, agent/case-study inventory, analytics.

## Principles the code enforces

- Never fabricate company information or contact details; only literal on-page values are stored.
- Nothing is sent without a person's approval (follow-up auto-send is **off by default**, see [Safety switches](#safety-switches)).
- Free-first: free/self-hosted defaults; paid services are opt-in.
- Secrets never live in the repo; signing fails closed if `AUTH_SECRET` is missing.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · PostgreSQL + Prisma 6 · NextAuth v5 (credentials, JWT) · Zod · Nodemailer / imapflow · Vitest. AI is behind a provider interface with automatic failover across Ollama, Groq, Cerebras, Mistral, Hugging Face, Cloudflare Workers AI, Cohere, Gemini, OpenAI and Anthropic.

## Getting started

**Requirements:** Node 22+, PostgreSQL 14+.

```bash
npm ci                      # also runs `prisma generate`
cp .env.example .env        # then fill in the values (see below)
npx prisma migrate deploy   # apply migrations to your database
npm run db:seed             # creates the admin user (needs SEED_ADMIN_PASSWORD)
npm run dev                 # http://localhost:3000
```

Minimum `.env`: `DATABASE_URL`, `AUTH_SECRET` (`npx auth secret`), and `SEED_ADMIN_PASSWORD` (12+ characters, used once by the seed script and never printed). Everything else is optional; features degrade gracefully when their keys are absent. For AI, the easiest free start is [Ollama](https://ollama.com) with `ollama pull llama3.1`.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Run, build, serve |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit tests (integration tests are skipped unless `TEST_DATABASE_URL` is set) |
| `npm run test:int` | Everything, including real-Postgres integration tests, against a scratch `*_test` database it creates and migrates for you |
| `npm run db:migrate` | Create/apply a dev migration |
| `npm run db:seed` | Seed admin user, demo CRM data, agent inventory |

CI (`.github/workflows/ci.yml`) runs typecheck, lint, tests, build and a critical-severity dependency audit on every push and pull request.

## Safety switches

| Variable | Default | Meaning |
|---|---|---|

## Security notes

- Server-side fetches of lead-supplied URLs go through `src/server/security/safe-fetch.ts`: public addresses only (enforced at connect time), per-hop redirect validation, size/time/port limits, and `robots.txt` is honoured.
- Login is throttled (8 failures per 15 minutes per email) and privileged actions (approve, send, bulk delete, auto-send, login) are recorded in `AuditLog`.
- Inbox polling never changes message flags on the connected mailbox.

## Background work

Long-running work (bulk lead jobs, company research, the scheduled heartbeat) runs as **durable workflows** built on the [Workflow SDK](https://workflow-sdk.dev) (`src/workflows`). Each unit of work is a persisted, retried step, so progress survives crashes and redeploys.

- **Bulk jobs** (`background-job-tick.ts`): one lease-protected tick per step. A lease means two workers can never process the same lead, a worker that dies releases its work when the lease expires, and a cancelled job can't be overwritten by a tick already in flight.
- **Research** (`research.ts`): three checkpointed stages; the next stage is always derived from what is already saved, so it is idempotent and resumable.
- **Heartbeat:** one Vercel Schedule (`vercel.json`, every 15 minutes, the Hobby minimum) calls `/api/internal/maintenance`, which starts a workflow that (1) restarts jobs and research runs that have gone quiet, (2) polls the inbox, (3) moves the global Day 3/7/14 follow-ups along (drafts ahead into the review queue, sends the approved ones inside the sending window), and (4) advances every active outreach campaign (drafting, scheduling, sending what is due, approved and allowed). The route refuses every request unless `CRON_SECRET` is set. No manual button is needed for follow-ups to go out, and nothing unreviewed can: there is no setting that allows it.
- **Why a recovery sweep exists:** in local development a killed server does not resume in-flight workflow runs (verified: a job killed at 255/300 stayed frozen). The sweep restarts it and it completes with no duplicate results. Whether Vercel's managed runtime recovers on its own is not verified, and the design doesn't depend on it.

## Deployment

Vercel (auto-deploy from the production branch) + a hosted Postgres such as Neon. Set the same environment variables in the Vercel project, including `CRON_SECRET` (16+ random characters) for the heartbeat. **Apply migrations before or with each deploy:** `npx prisma migrate deploy` against the production `DATABASE_URL`. Automating this is on the roadmap; today it is a manual step. Hobby limits that shaped the design: schedules run at most every 15 minutes with up to 15 minutes of jitter and 5,000 runs per billing period, so one schedule does all the periodic work.

## What works today

Verified by the automated checks on every change: typecheck, lint, **669 tests** (unit tests plus integration tests that run against a real, freshly migrated Postgres: the job engine, SendGate, inbox sync, reply intelligence, campaigns, CRM and merge, reports, integration health, key rotation, user administration and erasure) and a production build. Several safety properties are also checked by *mutation*: the code is deliberately broken and the test is confirmed to fail. Roles, session revocation, the reports page and CSV, the integrations page and the admin pages were additionally exercised over real HTTP against a running server with temporary users, which found two real bugs that the unit tests had not (a revoked session still being accepted, and the sign-in endpoints breaking behind the new proxy), both now fixed and guarded by tests.

Not verified: the later migrations have not been applied to a production database and this version has not been deployed (see `docs/DEPLOYMENT.md`); inbox handling has not been run against a large real mailbox; the reply classifier is measured only against a small developer-written golden set (see `docs/INTEGRITY.md`).

## Reports

`/reports` shows activity over time, the lead funnel, outreach performance (by angle, framework, inbox or campaign), deliverability by inbox, pipeline, and AI usage and cost, for a preset or a custom date range. Every number is counted from records in the app (nothing is estimated), every chart has a table under it, and every report downloads as CSV (`/api/reports/<name>/csv`) with the same rows as the page.

How to read it honestly:

- Ranges are UTC and half-open internally; custom dates are inclusive as a person reads them (max 366 days). Charts use days up to 31 days, weeks up to about six months, then months.
- The funnel follows the cohort of leads *added* in the range and counts a lead at every stage it reached or passed, so conversions never exceed 100%.
- Performance and deliverability cover **first emails** sent in the range. Follow-ups don't record which inbox sent them. Spam complaints are not reported back over IMAP, so they are shown as not tracked rather than zero. Small groups are shown as they are: weigh a rate by the number it is based on.
- AI **cost** needs prices, which providers don't report. Set them under Settings key `ai.prices` (`{ "provider/model": { inputPerMillion, outputPerMillion, currency } }`, minor units). Calls without a price are counted and flagged, and the cost is shown as a lower bound.
- CSV cells that begin with `=`, `+`, `-` or `@` are prefixed with an apostrophe so a hostile company name can't run as a spreadsheet formula.

## Integrations health and the credential vault

`/integrations` shows whether the database, each AI provider, each mailbox (SMTP and IMAP) and n8n are working. Status is a small state machine kept per integration: one failed check is *degraded*, three in a row is *down*, one success is *healthy* again, and "last worked" is never overwritten by a failure. Checks run on **Check now** and every 15 minutes in the existing maintenance workflow.

What a check does, and doesn't: the database gets `SELECT 1`; a mailbox gets a real login (SMTP handshake, IMAP read-only connect) and **never sends mail**; n8n gets an HTTP request to its base URL. AI providers are judged from the app's own recorded calls, so no quota is spent probing them: a provider with no calls in the last 7 days doesn't appear, and one recorded call is counted once, so a single failure can't turn into "down" just by waiting. Anything that can't be probed honestly (for example an inbound webhook we only receive) shows as *not set up* or *no data yet*, not as a made-up status. Stored error text has secrets removed.

**Key rotation.** Mailbox passwords are AES-256-GCM encrypted. By default they use a key derived from `AUTH_SECRET` (unchanged from before). To rotate without losing anything: set `VAULT_KEY_2` (32+ random characters), set `VAULT_ACTIVE_VERSION=2`, redeploy, then press **Re-encrypt credentials**. Each value is re-encrypted, decrypted again and compared before it is written; one that fails (for example its old key was removed) is reported and left untouched, and the run can be repeated. Keep old keys set until the page says nothing is left on them. Every rotation is audited (counts only, never values). A guard test fails if a new encrypted column is added to the schema without being covered by rotation.

Not built: credentials for AI providers and other third-party services still come from environment variables (not the database), and webhook signing-secret management and routing edits are not part of this step.

## Roles, sessions and administration

Three roles: **Administrator** (everything, including people, secrets and settings), **Member** (day-to-day work: leads, outreach, approvals, the kill switch) and **Viewer** (read-only). The rules live in one pure, tested file (`src/server/rbac/policy.ts`) with a full role-by-method-by-path matrix test, and are applied in two layers: a request proxy (`src/proxy.ts`) in front of every API route and the admin pages, and an authoritative check on every `auth()` call. A test fails if an API route neither authenticates nor is on the short, explicit public-by-design list (webhooks, unsubscribe and similar, which protect themselves with signatures or signed tokens).

**Sessions are validated against the database on every read**: the user must still exist, be active, and match their `sessionVersion`, and the role comes from the database, never the token. Changing someone's role, deactivating them or resetting their password bumps that version, so their open sessions end immediately, not when the token expires. Users are deactivated rather than deleted so their history (audit, notes) stays intact. You can't change your own role or deactivate yourself, and the last active administrator can't be demoted or deactivated (tested, including two simultaneous attempts). A deactivated account can't sign in and the failure looks the same as a wrong password. One-time effect of upgrading: sessions issued before roles existed carry no role and are asked to sign in again.

Administrators get **Users** (add people, set roles, reset passwords, deactivate), the **Audit log** (filter by action, record type and date, paged; entries hold ids and counts, never passwords or message bodies) and **Data requests**: export everything held about a company as a file, or erase it. Erasure removes the company, its contacts, leads, notes, tasks, deals, research, outreach, conversations, stored inbox mail and threads, meetings, provenance and merge records, but **keeps a do-not-contact entry for every contact address** and the audit entries, which hold only ids and counts. A test seeds personal data across every kind of table and then scans every text, JSON and array column of the whole database to prove nothing is left except those deliberate records. Erasure can't reach backups or mail already delivered, and can't be undone.

Not built: self-service password change, invitations by email (an administrator sets the first password), and automatic data-retention purges.

## Design system

All colour comes from semantic tokens in `src/app/globals.css` (`background`, `surface`, `surface-raised`, `border`, `border-strong`, `foreground`, `muted`, `accent`, `success`, `warning`, `danger`, `info`), defined once each for light and dark and resolved in three states: system preference, explicit light, explicit dark. Components use the tokens through Tailwind classes and never a colour literal, so a theme change is a token change. Text and control pairs were checked against WCAG AA (4.5:1 for text, 3:1 for controls) on every surface.

Shared building blocks live in `src/components/ui` (Button, Badge, Card, Input/Select, Skeleton, EmptyState, StatTile, PageHeader). Use `border-border-strong` for any interactive control (the plain `border` token is for decorative hairlines only), `Skeleton` for loading, and `EmptyState` for empty lists. Dashboard routes have shared loading, error and not-found boundaries.

## Email compliance

Outreach and follow-up emails are sent only through `SendGate` (`src/server/services/send-gate.ts`), which blocks a message unless **all** of these hold: the address is valid; the company is not seeded demo data (which is never emailed, even when approved); it is not on the do-not-contact list (address or domain, managed under **Do-not-contact**: anyone can add, only an administrator can remove); nobody at the company has unsubscribed; a person approved THAT message or the wording it is filled into (for every kind of mail, with no switch or setting that relaxes this: the gate is tested against every combination of its other inputs); and your sender identity and postal address are configured. For campaign mail it also enforces: the global kill switch is off, the campaign is active, it is inside the campaign's sending window, and the campaign's daily cap isn't used up.

Set `COMPLIANCE_SENDER_NAME` and `COMPLIANCE_POSTAL_ADDRESS` (see `.env.example`). Every outreach email then carries that identity, the address, an unsubscribe link, and RFC 8058 one-click `List-Unsubscribe` headers. Until both are set, outreach is **blocked, not sent with placeholders**. Set `APP_URL` to your public URL so the unsubscribe links work from a recipient's inbox. Unsubscribe links are signed with `AUTH_SECRET`; opening one only shows a confirmation, and the recipient must confirm. Inbound replies classified as unsubscribe also add a suppression entry (removable if the classifier was wrong).

Compliance requirements differ by country and change over time. This software provides the mechanisms; confirm what applies to your markets.

## Data integrity

- **Provenance:** each contact field records where it came from: `VERIFIED` (read literally from the company's own page, with the URL), `UNVERIFIED` (CSV, provider, manual entry, AI inference), or `UNAVAILABLE` (searched, not found). The lead page shows this per contact; data from before tracking shows "Source not recorded".
- **Research grounding:** AI-cited evidence is checked against the pages actually fetched. A cited URL that was never retrieved is dropped, weak support is flagged, confidence is capped, and the statement is labelled. This is a lexical check; it can't prove a claim true.
- **AI usage:** every AI provider attempt (success and failure) is recorded; `GET /api/ai/usage` shows per-provider runs, failures, tokens and the last error, so quota exhaustion is visible.

## Known gaps

- Lead scores are stored without their reasoning (planned with the scoring rework).
- The durable workflows have been run end to end locally, but **not yet on Vercel itself**: schedule validity, `CRON_SECRET` delivery and the managed workflow runtime are verified only by the platform's docs until the first deploy.
- 7 high-severity advisories remain in the auth, Prisma and nodemailer dependency chains (no safe in-range fix).

## Documentation

Start here:

- [`docs/SETUP.md`](docs/SETUP.md): run it locally, with a safe sandbox for demos.
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md): Vercel + Neon, migrations, what runs in the background.
- [`docs/RUNBOOK.md`](docs/RUNBOOK.md): stop sending, handle a data request, read a health row, rotate keys, recover access.
- [`docs/INTEGRITY.md`](docs/INTEGRITY.md): what the system will and won't claim, where each guarantee is enforced, and what is not verified.
- [`docs/adr/`](docs/adr/README.md): the decisions that shaped it and what each costs.

Older design documents: `docs/architecture.md`, `docs/database-schema.md`, `docs/workflows.md`, `docs/agent-system.md`, `docs/research-api.md`, `docs/cost-and-providers.md`, `docs/implementation-plan.md`. These predate the outreach campaigns, inbox, CRM, reports, health and administration work; where they disagree with the code or the documents above, the code and those documents win.
