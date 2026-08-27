# Architecture — Vertixes Global AI Sales & Agency OS

## 1. What this is

An internal operating system for Vertixes Global's own agency: it turns
`Lead → Research → Problem → Solution → Pitch → Conversation → Meeting → Client`
into a supervised, semi-automated pipeline. Single admin user at launch,
architected so more users, more autonomy, and more integrations can be
turned on later without a rewrite.

This is a standalone project — no code or database shared with anything
else on this machine.

## 1a. Free-first architecture policy

**Every phase from here on defaults to free/self-hosted/open-source,
and never silently introduces a paid dependency.** Concretely:

- The AI provider defaults to a local, free **Ollama** model; OpenAI/
  Anthropic are optional paid upgrades selected via config, never
  hardcoded as a requirement.
- Lead discovery defaults to manual entry/import — no paid data
  provider is assumed, and leads are never fabricated to fill the gap.
- Storage defaults to local disk; the database is self-hosted
  PostgreSQL; n8n is expected self-hosted.
- Every external capability sits behind an interface
  (`AIProvider`, `LeadProvider`, `EmailProvider`, `CalendarProvider`,
  `WebsiteAnalyzer`, `StorageProvider`, ...) specifically so a free
  implementation can be swapped for a paid one later without touching
  call sites.
- If a feature genuinely needs a paid service, that's stated plainly —
  what it costs, what the free alternative is and its limitations, and
  how to swap it in — never faked or silently called.

See `cost-and-providers.md` for the full per-integration breakdown
(purpose, free option, paid option, cost estimate, current status,
replaceability) and Settings → the integrations table for live
configured/not-configured + free/paid status.

## 2. High-level system

```
                        ┌─────────────────────────┐
                        │        Next.js app        │
                        │  (App Router, TypeScript)  │
                        │                            │
                        │  UI  +  Server Actions/API │
                        └─────────────┬──────────────┘
                                      │
                    ┌─────────────────┼─────────────────┐
                    │                 │                 │
              ┌─────▼─────┐    ┌──────▼──────┐    ┌──────▼──────┐
              │ PostgreSQL │    │  AI Provider │    │   n8n        │
              │  + Prisma  │    │  Abstraction │    │ (automation/ │
              │ (+pgvector)│    │ (OpenAI/     │    │  orchestration)│
              │            │    │  Anthropic/…)│    │              │
              └────────────┘    └──────────────┘    └──────┬───────┘
                                                             │
                                          ┌──────────────────┼──────────────────┐
                                          │                  │                  │
                                    ┌─────▼────┐      ┌──────▼─────┐    ┌───────▼──────┐
                                    │  Email    │      │  Lead/Data  │    │  Calendar    │
                                    │ Provider  │      │  Providers  │    │  Provider    │
                                    │ (SMTP/    │      │ (search/    │    │ (booking)    │
                                    │  Gmail)   │      │  scraping)  │    │              │
                                    └───────────┘      └────────────┘    └──────────────┘
```

Principles:

- **PostgreSQL is the single source of truth.** n8n never owns business
  state; it reads/writes through the app's API.
- **n8n is the orchestration layer**, not a dependency of the UI. The
  frontend never calls n8n directly — it calls the app's own API routes,
  which trigger or receive from n8n via webhooks.
- **AI is provider-agnostic.** All AI calls go through a single
  `AIProvider` interface so the model/vendor can change via config.
- **Every external capability is behind an interface**
  (`LeadProvider`, `CompanyResearchProvider`, `WebsiteAnalyzer`,
  `EmailProvider`, `CalendarProvider`) so a provider can be swapped or
  stubbed without touching business logic.
- **Human approval is a first-class state**, not an afterthought —
  outreach, sends, and (later) higher-risk agent actions sit in an
  approval queue until a human acts.

## 3. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| Frontend | Next.js (App Router) + React + TypeScript | Server Components for data-heavy views, client components for interactive ones |
| Styling | Tailwind CSS + shadcn/ui-style primitives | dark-first theme, design tokens in `globals.css` |
| Backend | Next.js Route Handlers (`/api/*`) + Server Actions | Thin controllers; logic lives in `src/server/services/*` |
| Database | PostgreSQL | Prisma migrations, no giant unstructured JSON where relational fits |
| ORM | Prisma | Single schema, typed client |
| Vector search | `pgvector` extension on the same Postgres | Swappable behind a `VectorStore` interface for Pinecone later |
| Auth | Auth.js (NextAuth) credentials provider, single admin seeded at setup | Schema supports multiple users/roles from day one |
| AI | Custom `AIProvider` interface, OpenAI-compatible + Anthropic adapters | Model choice per-task via config, not hardcoded |
| Automation | n8n (separate service, self-hosted or n8n cloud) | Talks to the app only via signed webhooks/API keys |
| Email | `EmailProvider` interface — SMTP adapter first, Gmail API adapter later | Sending gated by the approval system |
| File/object storage | `StorageProvider` interface — local disk in dev, S3-compatible adapter for prod | Used for screenshots, generated site concepts, case study media |
| Deployment | App → Vercel (or any Node host); Postgres → managed provider (Neon/Supabase/RDS); n8n → separate host | Documented in `implementation-plan.md` |

## 4. Directory layout (Phase 1 target)

```
agentic system/
  docs/                      architecture, schema, agents, workflows, plan
  prisma/
    schema.prisma
    migrations/
    seed.ts                  demo data (clearly flagged isDemo)
  src/
    app/                     Next.js App Router
      (dashboard)/           authenticated shell + nav
        overview/
        leads/ leads/import/   CSV lead-import wizard (Phase 4)
        campaigns/ opportunities/ research/
        outreach/ conversations/ followups/ meetings/ pipeline/
        agents/ case-studies/ website-concepts/
        workflows/ activity/ n8n/
        analytics/
        settings/
      api/                   route handlers, one folder per resource
      login/
      report/[token]/        public, unauthenticated client report page (Phase 4)
    components/
      ui/                    design-system primitives
      dashboard/             cards, charts, tables shared across sections
      client-report/         shared client-report renderer (dashboard preview + public page)
    server/
      services/              business logic per domain (leads, research, matching, outreach, ...)
      providers/             interfaces + adapters (AIProvider, EmailProvider, ...)
      auth/
      db.ts                  Prisma client singleton
    lib/                      shared utils, validation schemas (zod)
    types/
  .env.example
```

## 5. Human-in-the-loop levels

The architecture supports (see `agent-system.md` for detail):

- **Level 1** (initial default): AI researches + drafts everything, human
  approves every outbound action.
- **Level 2–5**: progressively wider AI autonomy for follow-ups and
  routine conversations, configured per-campaign in `Settings`, enforced
  by an `escalationThreshold` and an `AuditLog` on every automated action.

## 6. Security & config

- All provider secrets (AI keys, email credentials, n8n webhook secret,
  calendar tokens) live server-side only, in env vars, surfaced in
  `Settings` as **status indicators** ("configured" / "not configured"),
  never echoed back to the client.
- Any feature whose provider isn't configured is visibly marked
  "Requires configuration" in the UI rather than silently no-op'ing or
  faking output.
