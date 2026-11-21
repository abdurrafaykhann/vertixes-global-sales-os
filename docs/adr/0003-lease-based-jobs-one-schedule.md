# 3. A lease-based job engine driven by one schedule

**Status:** accepted

## Context
The deployment target is serverless (Vercel Hobby): no long-lived worker, and a schedule may fire at most every 15 minutes with jitter and a monthly run budget. Long work (research, bulk jobs, campaigns) must survive a function ending, a retry, or two runs overlapping.

## Decision
Work is expressed as jobs and steps with durable workflows. A runner claims a job with a time-limited lease and renews it while working; if a runner disappears, the lease expires and the next maintenance run recovers the job. One schedule calls one maintenance workflow whose independent steps (recover, poll inbox, follow-ups, campaigns, health) each retry on their own, so one failure never blocks the rest.

## Consequences
- Overlapping or repeated runs are safe by construction: a lease can be held by one runner.
- Latency is bounded below by the schedule (up to roughly 15 to 30 minutes for a scheduled send). Accepted for a human-approved sales workflow.
- Moving to a paid tier or a dedicated worker needs only a faster trigger, not a redesign.
- The platform behaviour of the schedule and the workflow runtime is verified against its documentation and local runs, and is checked again on the first real deploy (see `docs/DEPLOYMENT.md`).
