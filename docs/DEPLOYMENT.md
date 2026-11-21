# Deployment (Vercel + Neon)

The app is designed for one Vercel project and one Postgres database. Hobby-tier limits shaped the design: a schedule may run at most every 15 minutes (with up to 15 minutes of jitter), so a **single** schedule does all periodic work.

## One-time setup

1. Create a Postgres database (Neon free tier works). Copy its connection string.
2. Create a Vercel project from this repository. Framework: Next.js.
3. Set environment variables in the Vercel project (Production):

   | Variable | Notes |
   |---|---|
   | `DATABASE_URL` | Pooled connection string |
   | `AUTH_SECRET` | `npx auth secret`. **Changing it later invalidates every session and every stored mailbox password that still uses the default key**, so set it once |
   | `APP_URL` | Your public `https://` URL. Unsubscribe links use it |
   | `CRON_SECRET` | 16+ random characters. The maintenance route refuses every request without it |
   | `COMPLIANCE_SENDER_NAME`, `COMPLIANCE_POSTAL_ADDRESS` | Required before any outreach can send |
   | AI / SMTP / IMAP keys | As needed, see `.env.example` |
   | `VAULT_KEY_2`, `VAULT_ACTIVE_VERSION` | Only when rotating the credential key |

4. Apply migrations to the production database **before** the code that needs them goes live:

   ```bash
   DATABASE_URL="<production url>" npx prisma migrate deploy
   ```

   Every migration in this project is additive (new tables, columns and enum values; nothing is dropped or rewritten), so the previous deploy keeps working against the migrated database. Applying them first is the safe order.

5. Create the first administrator: `SEED_ADMIN_PASSWORD=... npm run db:seed` against the production database (or add a user by SQL). The seed also creates synthetic demo data; delete it from Settings if you don't want it in production.

## Every deploy

1. `npx prisma migrate deploy` against production (a no-op if nothing is new).
2. Deploy. CI (`.github/workflows/ci.yml`) has already run typecheck, lint, all tests including the integration tests against a freshly migrated database, the build, and a critical-severity dependency audit.
3. Open **Integrations health** and press **Check now**.

## What runs in the background

`vercel.json` declares one schedule, every 15 minutes, calling `POST /api/internal/maintenance`. It starts the maintenance workflow, whose independent steps each retry on their own:

1. recover stuck background jobs and research runs,
2. poll the inbox (read-only) and classify replies,
3. scan for due follow-ups on older (pre-campaign) sequences,
4. advance every active outreach campaign (draft into the review queue, send what is approved, due and allowed),
5. refresh integration health.

One step failing never blocks the others.

## After upgrading across roles (M13)

Sessions issued before roles existed carry no role, so those users are asked to sign in again once.

## Not yet verified on the platform

The durable workflows and the schedule have been run end to end locally, but schedule validity, `CRON_SECRET` delivery and the managed workflow runtime are, until the first deploy that includes them, verified only against the platform's documentation. Check the first scheduled run in the Vercel dashboard.
