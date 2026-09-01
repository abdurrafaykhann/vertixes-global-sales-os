# Cost & Provider Registry — Free-First Architecture

This is the source of truth for what this system actually costs to run,
and which parts are free today vs. optional paid upgrades later. Every
external dependency lives behind an interface (see `architecture.md`
§3) specifically so any row below can move from "Free option" to "Paid
option" as a config change, never a rewrite.

**Policy:** default to free/self-hosted/open-source. A paid service is
never added silently, never faked, and never made a hard dependency —
see `implementation-plan.md` for which phase introduces each row.

---

## AI (`AIProvider`)

| | |
|---|---|
| **Purpose** | Runs every AI task in the pipeline (research, problem discovery, matching, outreach copy, conversation classification). |
| **Free option** | **Ollama**, self-hosted (https://ollama.com), plus seven free cloud fallbacks for when Ollama isn't reachable (e.g. a Vercel deployment), all no card required: **Groq** (https://console.groq.com), **Cerebras** (https://cloud.cerebras.ai), **Mistral** (https://console.mistral.ai), **Hugging Face** (https://huggingface.co/settings/tokens), **Cloudflare Workers AI** (https://dash.cloudflare.com/sign-up — needs an Account ID too), **Cohere** (https://dashboard.cohere.com/api-keys), and **Gemini** (https://aistudio.google.com/apikey). Used automatically, in that order, when configured — see `getAIProvider()` in `src/server/providers/get-ai-provider.ts`. Cohere (~1,000 calls/month) and Gemini (20 requests/day, confirmed live) have the stingiest free tiers, which is why they're last among the free options. |
| **Providers evaluated and skipped** | GitHub Models (fully retired July 2026), OpenRouter (free-model catalog documented as rotating monthly — a specific `:free` model id can vanish without warning), NVIDIA NIM (model catalog churns and page content wasn't reliably fetchable to confirm a current id), SambaNova (exact free-tier base URL/model naming couldn't be confirmed without an account), Together AI and DeepInfra (conflicting reports on whether a card is now required) — skipped rather than guess and risk shipping another wrong-model-id bug like the Cerebras/Gemini ones below. |
| **Free option limitations** | Local open models (Llama 3.1, Mistral, etc.) are noticeably weaker than frontier hosted models at structured extraction, nuanced sales copy, and long-context research synthesis. Needs a machine with enough RAM/VRAM to run the model at usable speed. Confirmed in practice with `llama3.2:3b` on CPU: each pipeline call took 1-3+ minutes, a full research run took ~6-9 minutes, and early attempts needed prompt fixes to stop it from mislabeling neutral facts as "problems" and to keep confidence scores on a correct 0-100 scale (see implementation-plan.md Phase 4). A larger/paid model would likely need less of this correction. The free cloud tiers (Groq in particular, 8000 TPM) have real per-minute token limits that a big bulk batch can hit — confirmed in production. |
| **Automatic per-call failover** | `getAIProvider()` doesn't just pick one provider statically — when more than one is configured, it wraps them in `FallbackAIProvider`, which tries them in order for each individual call and only moves to the next if the current one throws, and reports every provider's actual failure reason (not just the last one) if all of them fail. If Groq's free-tier rate limit is exhausted mid-bulk-run, that one call falls through to Cerebras, Mistral, or Gemini instead of failing the whole job. Configuring 2-3 free providers meaningfully increases reliability for bulk work (see "Background Jobs" below) at zero extra cost — but note free tiers are typically capped per DAY, not just per minute, so a big bulk run (dozens of leads, each costing several AI calls) can still exhaust every configured free provider's daily quota in one sitting; confirmed live running two duplicate 50-lead jobs at once. |
| **Paid option** | OpenAI (`gpt-4.1`-class) or Anthropic (Claude) hosted APIs — last in the fallback order. |
| **Estimated paid cost** | Roughly $0.50–$5 per 1M tokens depending on model tier; a full research+problem+strategy+outreach pass on one lead is a few thousand tokens, so pennies per lead at hosted-API rates — but it scales with lead volume, unlike the free tiers. |
| **Current status** | All providers implemented and exercised live end-to-end with Ollama (`llama3.2:3b`, CPU-only) in Phase 4 — research, problem discovery, solution matching, sales intelligence, and client-report generation all ran successfully against a real company. Two real reliability fixes came out of that: `OllamaProvider` now passes a real JSON Schema (`format`) instead of the bare `"json"` string, since small local models otherwise drift from the requested structure; and its request timeout is 12 minutes, not a few seconds, since CPU-only inference on a multi-call pipeline genuinely takes minutes per call and this runs as a background job. |
| **Required config** | None for Ollama (just install + run it). `GROQ_API_KEY` / `CEREBRAS_API_KEY` / `GEMINI_API_KEY` for the free cloud fallbacks — set as many as you want for more failover depth. `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` only if you opt into a paid provider. |
| **Replaceability** | Full — `AI_PROVIDER` env var pins to exactly one vendor (no fallback, useful for testing); otherwise auto-detection builds the fallback chain. No call site imports a vendor SDK directly. |

### Background Jobs (bulk AI-heavy actions)

A bulk action over many leads (e.g. "qualify and research all my leads" from the AI Assistant, or a CSV import with auto-pipeline on) cannot run inside a single request on serverless — a function invocation has a maximum duration, and even one lead's research chain can take a while, let alone dozens sequentially. These are processed as a `BackgroundJob` (`src/server/services/background-jobs.ts`): one lead per tick, each tick fully awaiting that lead's work before it saves progress and fires the next tick itself (a self-call, not something the browser drives). This means the job keeps advancing purely on the server, indefinitely — closing the browser tab or the laptop does not stop it. Progress and an ETA (from a rolling average of real per-lead time) are visible on the **Jobs** page at any time, and a job that looks stuck (no tick in 90s) is nudged back to life the next time anyone checks its status.

## Lead Discovery (`LeadProvider`)

| | |
|---|---|
| **Purpose** | Finds real companies matching a campaign's industry/location/size. |
| **Free option** | Manual entry (built, Phase 2), CSV import (not yet built), and public sources you research yourself. |
| **Free option limitations** | No automated bulk discovery — you add or import companies yourself rather than the system finding them. |
| **Paid option** | A commercial lead/firmographic data API (e.g. Apollo, Clearbit, Crunchbase-style providers). |
| **Estimated paid cost** | Typically $50–$500+/month depending on volume and provider — varies widely, get a quote before committing. |
| **Current status** | `NotConfiguredLeadProvider` is the only implementation — campaigns are created but honestly report zero automated leads until a real provider is wired in. **No fabricated leads are ever generated.** |
| **Required config** | None currently — nothing to configure until a real provider is chosen. |
| **Replaceability** | Full — `getLeadProvider()` in `src/server/providers/lead-provider.ts` is the single swap point. |

## Web Research / Website Analysis (`WebsiteAnalyzer`, `CompanyResearchProvider`)

| | |
|---|---|
| **Purpose** | Fetches a prospect's public web pages for the Business Research Agent and Website Audit Engine. |
| **Free option** | Direct `fetch()` of public pages (no API), combined with the AI provider to summarize/extract. Lighthouse-style metrics can run locally via the open-source `lighthouse` npm package. |
| **Free option limitations** | No JS-rendering for heavy SPA sites without a headless browser (Playwright/Puppeteer — both free, but need to be installed and add build/runtime weight); no built-in proxy/anti-bot handling. |
| **Paid option** | A hosted scraping/rendering API (e.g. ScraperAPI, Browserless) or a hosted Lighthouse/PageSpeed API tier beyond free quota. |
| **Estimated paid cost** | Free tiers commonly cover low volume (e.g. Google PageSpeed Insights API is free with rate limits); paid scraping APIs start around $20–$100+/month at moderate volume. |
| **Current status** | Not yet implemented — first built in Phase 4. |
| **Required config** | None for the free path. A scraping API key only if a paid provider is later chosen. |
| **Replaceability** | Planned behind a `WebsiteAnalyzer` interface before Phase 4 code lands. |

## Email Sending (`EmailProvider`)

| | |
|---|---|
| **Purpose** | Sends approved outreach and follow-ups, receives replies. |
| **Free option** | SMTP via a free-tier mailbox you already own (Gmail, a domain mailbox), or a local dev SMTP catcher (e.g. MailHog/Mailpit, self-hosted) for testing without sending real email. |
| **Free option limitations** | Gmail/free SMTP has daily sending caps (Gmail: ~500/day on a standard account) and weaker deliverability tooling (no built-in bounce/complaint webhooks) than dedicated transactional email providers. |
| **Paid option** | A transactional email platform (e.g. SendGrid, Postmark, SES beyond its free tier) for deliverability, bounce handling, and higher volume. |
| **Estimated paid cost** | Many have a free tier (e.g. low hundreds of emails/month); paid tiers typically start around $10–$20/month at low-thousands volume. |
| **Current status** | Not yet implemented — built in Phase 6, behind an `EmailProvider` interface with an SMTP adapter first. |
| **Required config** | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` (already in `.env.example`). |
| **Replaceability** | Interface planned before Phase 6 lands; SMTP is the default adapter, others added later without touching call sites. |

## Email Verification

| | |
|---|---|
| **Purpose** | Confirms a discovered contact email is real before outreach, to protect sender reputation. |
| **Free option** | Basic syntax + MX-record lookup (free, a few lines of code, no external service). |
| **Free option limitations** | Can't detect a full inbox, a catch-all domain silently accepting anything, or a role account, the way a paid verifier can. |
| **Paid option** | A dedicated verification API (e.g. NeverBounce, ZeroBounce). |
| **Estimated paid cost** | Usage-based, commonly $0.001–$0.01 per verification depending on provider/volume. |
| **Current status** | Not yet implemented. |
| **Required config** | None for the free path. |
| **Replaceability** | Will sit behind its own small interface when built, likely alongside Phase 6. |

## Calendar (`CalendarProvider`)

| | |
|---|---|
| **Purpose** | Books and syncs meetings for the CRM/Meetings feature. |
| **Free option** | Google Calendar API or Microsoft Graph Calendar API — both have generous free tiers for this kind of usage (personal/small-business volume). |
| **Free option limitations** | Free tier is per-Google-account quota, not a concern at this scale, but requires OAuth setup rather than a simple API key. |
| **Paid option** | A scheduling-as-a-service platform (e.g. Cal.com's hosted tier, Calendly API) if you want built-in booking-page UX instead of building it. |
| **Estimated paid cost** | Free self-hosted (Cal.com is open-source) or ~$10–$15/user/month for hosted scheduling platforms. |
| **Current status** | Not yet implemented — Phase 7. |
| **Required config** | `CALENDAR_PROVIDER`, `CALENDAR_API_KEY` placeholders exist in `.env.example`. |
| **Replaceability** | Interface planned before Phase 7 lands. |

## Website Generation (`WebsiteGenerationProvider`)

| | |
|---|---|
| **Purpose** | Produces the website redesign/concept demos in Phase 8. |
| **Free option** | Uses the same configurable `AIProvider` (Ollama-first) to generate HTML/copy directly — no separate paid generation service needed. |
| **Free option limitations** | Visual polish depends on the underlying model's code-generation quality; local models will produce rougher output than a frontier hosted model. |
| **Paid option** | Route this specific task to a stronger hosted model (OpenAI/Anthropic) via the existing `AITaskType` routing, without adding a new external dependency. |
| **Estimated paid cost** | Same token-based cost as any AI task — no separate platform fee. |
| **Current status** | Not yet implemented — Phase 8. |
| **Required config** | None beyond the AI provider already configured. |
| **Replaceability** | Reuses `AIProvider` — no new abstraction needed. |

## Object Storage (`StorageProvider`)

| | |
|---|---|
| **Purpose** | Stores generated website concepts, screenshots, case study media. |
| **Free option** | Local disk (`STORAGE_PROVIDER="local"`, the current default) — fine for single-machine development. |
| **Free option limitations** | Not durable/shared if you move the app to another host or run multiple instances; no CDN. |
| **Paid option** | S3-compatible storage (AWS S3, Cloudflare R2, Backblaze B2). |
| **Estimated paid cost** | Cloudflare R2 and Backblaze B2 both have free tiers (low tens of GB) and are pennies/GB beyond that — among the cheapest paid options if/when needed. |
| **Current status** | Interface planned for Phase 4/8; local disk is the default and current status shows "Free" in Settings. |
| **Required config** | None for local. `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` placeholders exist for later. |
| **Replaceability** | Interface swap point, not yet built (no storage writes exist before Phase 4). |

## PDF / Document Export

| | |
|---|---|
| **Purpose** | Lets a client report be saved/printed as a polished PDF. |
| **Free option** | The browser's native print-to-PDF, via a print-optimized stylesheet on the public report page and a "Print / Save as PDF" button (`window.print()`). Zero dependencies, zero cost, works in every browser. |
| **Free option limitations** | Pagination/pixel-perfect layout control is weaker than a dedicated rendering pipeline; the visitor (or Vertixes staff previewing) triggers it manually rather than the server generating a file automatically. |
| **Paid-adjacent option** | A headless-browser rendering pipeline (Puppeteer/Playwright — both free/open-source, but a much heavier dependency and more infrastructure to run reliably) for server-generated, downloadable PDF files. |
| **Estimated cost** | $0 either way — Puppeteer/Playwright are free; the only "cost" is added complexity/deploy weight, not money. |
| **Current status** | Print-based export implemented (Phase 4 — Reports). |
| **Required config** | None. |
| **Replaceability** | Swapping in server-side PDF generation later only touches the report page's export button — the underlying report content/data model doesn't change. |

## Vector Search

| | |
|---|---|
| **Purpose** | Semantic search over research reports/case studies (used by later matching/retrieval features). |
| **Free option** | `pgvector` extension on the same PostgreSQL instance already running — no new service. |
| **Free option limitations** | Less specialized than a dedicated vector DB at very large scale; irrelevant at this system's expected data volume. |
| **Paid option** | A managed vector database (e.g. Pinecone). |
| **Estimated paid cost** | Pinecone's free tier covers small projects; paid tiers start around $70+/month at meaningful scale. |
| **Current status** | Not yet needed by any built feature. |
| **Required config** | None yet — `pgvector` extension enablement happens when a feature first needs it (Phase 4+). |
| **Replaceability** | Planned as a `VectorStore` interface per `architecture.md`. |

## Automation Orchestration (n8n)

| | |
|---|---|
| **Purpose** | Runs/schedules the background workflow steps (research, follow-ups, reply monitoring, etc.). |
| **Free option** | Self-hosted n8n (open-source, free) — e.g. `docker run n8nio/n8n` or the community edition installed directly. |
| **Free option limitations** | You run and maintain the instance yourself (updates, uptime); no vendor support. |
| **Paid option** | n8n Cloud (hosted by n8n) if you'd rather not self-host. |
| **Estimated paid cost** | n8n Cloud starts in the ~$20–$50/month range depending on plan. |
| **Current status** | Not yet integrated — Phase 9. Phases 4–8 run their logic synchronously in-process so the app is fully usable before n8n is wired up at all. |
| **Required config** | `N8N_BASE_URL`, `N8N_WEBHOOK_SECRET` (already in `.env.example`), only needed once Phase 9 starts. |
| **Replaceability** | The webhook contract in `workflows.md` is the only coupling point — swapping self-hosted for n8n Cloud is a URL/secret change. |

## Database

| | |
|---|---|
| **Purpose** | Source of truth for all business data. |
| **Free option** | Self-hosted PostgreSQL (already what's running — local install on this machine). |
| **Free option limitations** | You manage backups/uptime yourself in development; fine for this stage. |
| **Paid option** | A managed Postgres host (Neon, Supabase, RDS) for production reliability/backups later. |
| **Estimated paid cost** | Neon and Supabase both have workable free tiers; paid tiers commonly start around $10–$25/month. |
| **Current status** | Self-hosted local Postgres in use today — $0. |
| **Required config** | `DATABASE_URL` (already set). |
| **Replaceability** | Full — Prisma doesn't care which Postgres host `DATABASE_URL` points to. |

## Observability

| | |
|---|---|
| **Purpose** | Logging/monitoring of the app and its background workflows. |
| **Free option** | Built-in `WorkflowRun`/`AuditLog` tables (already in the schema) plus console/server logs — no external service required to see what's happening. |
| **Free option limitations** | No alerting, dashboards, or long-term log retention beyond what's queryable in Postgres. |
| **Paid option** | A hosted monitoring platform (e.g. Sentry, Better Stack) if/when alerting matters. |
| **Estimated paid cost** | Most have usable free tiers at low volume; paid tiers typically start around $20–$30/month. |
| **Current status** | In-app logging only — $0. Nothing paid introduced. |
| **Required config** | None. |
| **Replaceability** | Additive only — adding a monitoring SDK later doesn't require removing anything. |

---

## Summary: what costs money today

**Nothing.** Every integration currently wired into the running app
(Postgres, Auth.js, the dashboard itself) is self-hosted or free. The
only provider adapters that exist so far (`OllamaProvider`,
`OpenAIProvider`, `AnthropicProvider`) default to the free, local
Ollama path unless you explicitly configure a paid key. As each later
phase lands, this document gets a row filled in with real numbers
rather than estimates, and the Settings page's Cost column reflects it.
