# Setup

Everything you need to run the app on a laptop, with no paid services and without any risk of emailing a real person.

## Requirements

- Node 22+
- PostgreSQL 14+ (a local install, or a free Neon / Supabase database)
- Optional: [Ollama](https://ollama.com) for free local AI, and [Mailpit](https://mailpit.axllent.org) as a safe "sandbox" mailbox

## First run

```bash
npm ci                      # also runs `prisma generate`
cp .env.example .env        # then edit .env
npx prisma migrate deploy   # creates every table
npm run db:seed             # creates the admin user and synthetic demo data
npm run dev                 # http://localhost:3000
```

Minimum `.env`:

| Variable | Why |
|---|---|
| `DATABASE_URL` | Your Postgres connection string |
| `AUTH_SECRET` | Signs sessions and unsubscribe links. Generate with `npx auth secret` |
| `SEED_ADMIN_PASSWORD` | 12+ characters. Used once by the seed script, never printed |

Everything else is optional and the app degrades gracefully without it (an unconfigured integration shows as "Not set up" on **Integrations health**, never as a fake success).

## A safe sandbox (recommended for any demo)

The seed creates **synthetic demo companies** on the reserved `.example` domain, which can never resolve or receive mail. On top of that, SendGate refuses to send to any record flagged as demo data (see `docs/INTEGRITY.md`), so a demo cannot email anyone even by accident.

To exercise the real sending path end to end without a real mailbox, run Mailpit (it catches mail and shows it in a web page) and point the app at it:

```
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_USER=demo
SMTP_PASSWORD=demo
SMTP_FROM=sales@demo.example
COMPLIANCE_SENDER_NAME=Demo Agency
COMPLIANCE_POSTAL_ADDRESS=1 Example Street\nExampleville
```

Demo records are blocked from sending, so to see a message arrive in Mailpit, create your own test lead with a `@example.test` address and approve its draft.

To remove all demo data: Settings, then "Delete demo data".

## Optional services

| Capability | Free option | Variables |
|---|---|---|
| AI | Ollama (`ollama pull llama3.1`) or a free cloud tier (Groq, Cerebras, Mistral, Hugging Face, Cloudflare, Cohere, Gemini) | `AI_PROVIDER`, `OLLAMA_*`, `GROQ_API_KEY`, ... see `.env.example` |
| Lead discovery | OpenStreetMap (no key) | optional `GOOGLE_PLACES_API_KEY` |
| Sending mail | Any SMTP mailbox | `SMTP_*`, or add mailboxes in Settings (stored encrypted) |
| Reading replies | The same mailbox over IMAP (read-only) | `IMAP_*` |
| Booking | Cal.com webhook | see Settings |
| n8n | Optional and being retired | `N8N_BASE_URL`, `N8N_WEBHOOK_SECRET` |

To send real outreach you must set `COMPLIANCE_SENDER_NAME` and `COMPLIANCE_POSTAL_ADDRESS`. Until both are set, SendGate blocks every send; it never invents placeholders.

## Running the checks

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (integration tests are skipped without a test database) |
| `npm run test:int` | Everything, including real-Postgres tests, against a scratch database named `<yours>_test` that the script creates and migrates. It refuses to run against any database whose name doesn't end in `_test` |
| `npm run eval:classifier` | Measures the reply classifier against the golden set |
| `npm run build` | Production build |

## Roles

The seed creates one **Administrator**. From **Administration, Users** they can add **Members** (day-to-day work) and **Viewers** (read-only). See the README section "Roles, sessions and administration".

## Rotating the encryption key for stored mailbox passwords

See the README section "Integrations health and the credential vault".
