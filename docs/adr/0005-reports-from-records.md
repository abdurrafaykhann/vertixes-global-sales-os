# 5. Reports counted from records, never stored

**Status:** accepted

## Context
Dashboards are where invented or drifting numbers hide: a stored counter that someone forgot to update, a rate computed over the wrong denominator, a chart that quietly fills gaps.

## Decision
Every report figure is computed from the underlying records at request time, in UTC, over half-open date ranges so adjacent ranges can't double-count an instant. The CSV export uses the same functions as the page, so they can't disagree. Funnels follow a cohort and count a lead at every stage it reached or passed. Where the data to answer doesn't exist (spam complaints, per-inbox follow-up deliverability, an AI price), the page says so instead of showing a zero.

## Consequences
- No reconciliation job, no stale counters; fixing a record fixes every report.
- Queries scan records on each load. Bounded by a maximum range (366 days) and by indexes added for the purpose. If volumes outgrow this, add materialised views *derived from* the same functions, never separate logic.
- Hand-computed fixtures in tests are the contract: a report change that alters a number must change a test deliberately.
