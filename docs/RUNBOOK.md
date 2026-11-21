# Runbook

What to do when something looks wrong. Each entry says how to tell, what to do, and what is safe.

## Stop all sending, now

**Outreach, Outreach campaigns, kill switch** (or `POST /api/outreach/kill-switch {"on": true}`). SendGate checks it on every message, so nothing sends after it is on, including mail already approved and scheduled. Turning it off resumes normal rules; nothing is sent in a burst, because every campaign still obeys its window and daily cap.

## A person asks not to be contacted

Add them under **Do-not-contact** (address or whole domain). SendGate checks the list on every send. An unsubscribe link click, a reply classified as an unsubscribe and a hard bounce add entries automatically. A wrongly added entry can be removed from the same page.

## A person asks to see or erase their data

**Administration, Data requests.** Search by company name, website or any contact's email. *Export* downloads everything held. *Erase* needs the company's exact name, removes the company and its people and keeps a do-not-contact entry for every address. It cannot reach backups or mail already delivered, and it cannot be undone.

## Something shows as Degraded or Down

**Integrations health.** One failed check is Degraded, three in a row is Down, one success clears it.

| Row | Likely cause | What to do |
|---|---|---|
| Database | Connection string, pool exhausted, provider outage | Check the provider's status; the app retries on its own |
| Sending (SMTP) | Wrong or rotated password, provider blocking the login | Re-enter the password in Settings (stored encrypted). The check logs in but never sends |
| Inbox (IMAP) | IMAP disabled, app password revoked | Same. Inbox polling is read-only and resumes from its saved cursor, so no mail is missed or duplicated |
| "could not be decrypted" | A `VAULT_KEY_n` was removed, or `AUTH_SECRET` changed | Restore the key; see key rotation below |
| AI provider | Rate limit or quota (the message says which) | The app already falls back to the next configured provider. Judged from real calls, so it clears on the next successful call |
| n8n | Optional; unreachable base URL | Ignore if you don't use it |

## Background work looks stuck

**Jobs** shows what is running. The 15-minute maintenance run restarts jobs and research runs that have gone quiet; a job is claimed with a lease, so two workers never run the same job. If a campaign's sending stopped, check in order: kill switch, campaign status (paused?), sending window, daily cap, whether the drafts are approved.

## A message was blocked and you don't know why

The review queue shows the reason in plain words, from this fixed list: invalid recipient, kill switch on, address suppressed, company has unsubscribed, not approved by a person, compliance identity not configured, campaign not active, outside sending window, daily cap reached, demo record.

## Rotate the stored-credential key

1. Add `VAULT_KEY_2` (32+ random characters) to the environment; keep every older key set.
2. Set `VAULT_ACTIVE_VERSION=2` and redeploy.
3. **Integrations health, Re-encrypt credentials.** Each value is re-encrypted, decrypted again and compared before it is saved; one that fails is reported and left untouched. Repeating the run is safe.
4. When the page shows nothing left on the old version, the old key can be retired.

## A user is locked out, or the last administrator can't sign in

Another administrator can reset any password under **Administration, Users**. If there is no other administrator, set a new password directly (the new hash must be a bcrypt hash; this script never prints it):

```bash
DATABASE_URL="<url>" NEW_PASSWORD="<12+ characters>" TARGET_EMAIL="<email>" node -e '
const { PrismaClient } = require("@prisma/client"); const bcrypt = require("bcryptjs");
(async () => { const db = new PrismaClient();
  await db.user.update({ where: { email: process.env.TARGET_EMAIL }, data: { passwordHash: await bcrypt.hash(process.env.NEW_PASSWORD, 12), disabledAt: null, sessionVersion: { increment: 1 } } });
  await db.$disconnect(); console.log("done"); })();'
```

Repeated wrong passwords lock an account for a cooling-off period automatically (the same lockout applies to unknown emails, so it doesn't reveal which accounts exist).

## A bad merge of two companies

**Leads, Duplicates** lists recent merges with an *Undo*. Undo restores every moved row from the merge's recorded snapshot. (Erasing a company deletes its merge records, so a merge involving an erased company can't be undone.)

## Restoring from a mistake in reports

Reports are computed from records on every page load; nothing is stored, so nothing to repair. If a number surprises you, the CSV download has the same rows as the page.
