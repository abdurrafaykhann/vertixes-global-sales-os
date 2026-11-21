# 7. Erasure keeps a do-not-contact entry

**Status:** accepted

## Context
When a person asks for their data to be erased, deleting everything, including the record that they must not be emailed, would let the next import or discovery run contact them again. That would turn an erasure request into the opposite of what they asked for.

## Decision
Erasure removes the company, its contacts, leads, notes, tasks, deals, research, outreach, conversations, stored inbox mail and threads, meetings, provenance and merge records, but first adds a do-not-contact entry for every contact address, and keeps audit entries (which hold ids and counts, never names or addresses). The suppression entry holds only the address and the reason. Erasure requires the exact company name as confirmation and is administrator-only.

Completeness is verified by a test that seeds personal data across every kind of table and then scans every text, JSON and array column in the database for any trace, rather than trusting a hand-kept list of tables. (That test found a table, mail threads, that a hand-kept list had missed.)

## Consequences
- The address remains in one place by design. Where the law requires deletion even of that, remove the entry deliberately and accept the risk of re-contact.
- Erasure can't reach backups or mail already delivered, and can't be undone. The UI and runbook say so.
- New tables that hold personal data must be added to erasure; the scan test will fail until they are.
