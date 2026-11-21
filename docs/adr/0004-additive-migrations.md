# 4. Additive-only migrations

**Status:** accepted

## Context
Code and schema deploy at different moments. If a migration removes or rewrites something the previous deploy still uses, there is a window where the live app breaks, and a bad migration can't be undone by redeploying old code.

## Decision
Every migration only adds: tables, nullable or defaulted columns, indexes, enum values. Nothing is dropped, renamed or rewritten in place. Each migration's SQL is read for destructive statements before it is accepted. Migrations are applied to the database first, then the code that uses them is deployed, and CI applies every migration to an empty database on each push.

## Consequences
- The previous version keeps working against a migrated database, so rollback of code is safe.
- Constraints that would need a data fix first are deferred (for example a unique index on `Lead(companyId)` is deliberately not added, and the README says so).
- Obsolete columns accumulate until a deliberate, separately planned clean-up.
