# Integrity: what this system will and won't claim

A sales tool is tempting to fake: invent a contact, round a number up, call a guess a fact. This project's rule is the opposite: **if the data to answer something doesn't exist, show that it doesn't, never a plausible substitute.** This page lists where that rule is enforced in code, and where the limits are.

## Data about companies and people

- **Provenance on every contact field.** Each field records where it came from: `VERIFIED` (read literally from the company's own page, with the URL), `UNVERIFIED` (CSV, provider, manual entry or AI inference) or `UNAVAILABLE` (searched, not found). The UI shows which. Data from before tracking says "Source not recorded".
- **No invented contacts.** Discovery returns what a source returned. Where a source has no email, the field is empty, not guessed from a name and a domain.
- **Research is checked against what was actually fetched.** A cited URL that was never retrieved is dropped, weak support is flagged and confidence is capped. This is a lexical check; it cannot prove a claim true.
- **Email validity is labelled.** MX checks record `MX_FOUND`, `NO_MX` or `UNCHECKED`; an unchecked address is shown as unchecked, not as valid.

## Sending

- **A person approves every message.** Every outreach, reply and follow-up needs a human's approval of that exact message (or of the wording a follow-up is filled into). There is no setting, flag or caller that relaxes this; a test enumerates every combination of the gate's inputs, and a source scan fails if the old "auto-send" switch reappears.
- **Demo data can never be emailed**, even when approved (rule `DEMO_RECORD`). The seed also uses the reserved `.example` domain.
- **Legal and unsubscribe wording is handled by deterministic rules, not by the model.** Whole-word matching for legal keywords, detection of unsubscribe requests in many phrasings, quoted text stripped before judging. The model's classification can add caution but can't remove it.
- **Every blocked send says why**, in plain words, from a fixed list, and is audited.

## Numbers

- **Reports are counted from records on every page load.** Nothing is stored or estimated. The funnel follows the cohort of leads added in the period, counting a lead at every stage it reached or passed, so a conversion can't exceed 100%. Rates with no denominator show a dash, never 0%.
- **Spam complaints are not tracked** (mailbox providers don't report them over IMAP), and are shown as "not tracked" rather than zero.
- **Deliverability by inbox covers first emails only**, because follow-ups don't record which inbox sent them.
- **AI cost needs prices.** Providers don't report prices, so cost is computed from a table you maintain. Calls with no price are counted and flagged, and the cost is shown as a lower bound.
- **Integration health is judged from real calls and real logins**, never from a paid probe or a made-up status. A configured provider that hasn't been called shows "No data yet". One recorded failed call is counted once, so waiting can't turn it into "down".
- **The reply classifier is measured, not asserted.** `npm run eval:classifier` runs it against a labelled golden set and prints the result; the golden set grows whenever a real miss is found. The golden set is small and written by the developers, so it is a regression check and not a claim about accuracy on live mail.

## People and access

- **Roles are enforced in two places**, the request proxy and the session check, and a policy matrix test covers every role, method and path class. A test fails if an API route neither authenticates nor is on the short list of routes that are public by design.
- **Sessions are validated against the database on every read.** Deactivating or changing someone ends their open sessions immediately.
- **Erasure is verified by scanning the whole database**, not by trusting a list of tables: a test seeds personal data across every kind of table, erases, then searches every text, JSON and array column for any trace. Only the deliberate records (the do-not-contact entry, and audit entries that hold ids and counts) may remain.
- **Credentials are encrypted at rest and never shown again.** Stored error messages have secrets removed. Audit entries never contain passwords or message bodies.

## What is not verified, and what is out of scope

- The durable workflows and the schedule have been run end to end locally, but **not yet on Vercel itself**, and the later migrations have not been applied to a production database. See `docs/DEPLOYMENT.md`.
- Inbox handling is tested with a fake IMAP client and an in-process SMTP server, plus real parsing fixtures. It has not been run against a large real mailbox.
- Erasure can't reach backups or mail already delivered to a recipient.
- Compliance requirements for commercial email differ by country and change; the software provides the mechanisms (identity, postal address, one-click unsubscribe, suppression), and confirming what applies to your markets is yours.
- 7 high-severity advisories remain in the auth, Prisma and nodemailer dependency chains with no safe in-range fix. CI fails only on critical advisories.
