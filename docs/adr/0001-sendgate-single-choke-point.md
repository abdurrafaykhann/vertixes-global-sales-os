# 1. One choke point for every outbound email

**Status:** accepted

## Context
Outreach, replies, scheduled follow-ups and campaign sends are created in different places by different code paths, some driven by AI. Safety rules (unsubscribes, suppression, approval, compliance, sending windows, a kill switch) are only worth anything if no path can skip them.

## Decision
Every email leaves through one function, `sendViaGate`, which re-checks a pure decision function (`decideSend`) immediately before sending. The decision is a table of facts in, allow or a coded block out, so it is tested exhaustively. A test scans the source to fail if any other code calls the mail provider's `send`, and another fails if a caller omits `companyId`.

## Consequences
- Adding a rule means adding one branch and one table of tests; every caller gets it.
- A rule that must hold for all mail (demo records are never emailed) is one line, not a hunt through call sites.
- The gate does I/O to load facts, so it is slightly slower than inlined checks. Accepted: correctness over milliseconds.
- There is deliberately no bypass flag, not even for tests of the gate's callers; tests use a capturing provider instead.
