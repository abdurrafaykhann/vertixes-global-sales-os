# Research API Reference (Phase 4)

All routes require an authenticated session (same as every other `/api/*`
route in this app) and return JSON. See `workflows.md` §Research job
architecture for the underlying job model and the future n8n contract.

## Start research

```
POST /api/research
{ "leadId": "<lead id>" }
```

Creates a `WorkflowRun` (`QUEUED`) for the lead's company and returns
immediately — the pipeline runs detached. Response `202`:

```json
{ "job": { "id": "...", "status": "QUEUED", "progress": 0, ... } }
```

`400` if the lead doesn't exist.

## Check job status

```
GET /api/research/[jobId]
```

```json
{ "job": { "id": "...", "status": "RUNNING", "currentStage": "AI analysis", "progress": 65, "errorMessage": null, ... } }
```

Poll this while `status` is `QUEUED` or `RUNNING`. Terminal states are
`COMPLETED`, `FAILED`, `CANCELLED`.

## List jobs for a lead

```
GET /api/research?leadId=<lead id>
```

```json
{ "jobs": [ /* newest first */ ] }
```

Used on page load to show the most recent job's state without waiting
for a new one to start.

## Retry a failed job

```
POST /api/research/[jobId]/retry
```

Creates a **new** `WorkflowRun` (same company/lead, `retryCount + 1`)
rather than mutating the failed one, so failure history isn't lost.
Response `202` with the new job, same shape as start.

## Retrieve research report + evidence + problems

```
GET /api/research/company/[companyId]
```

Returns the latest `ResearchReport` for the company, with the website
audit, all evidence, and all problems (each with its linked evidence)
nested — this single call covers "retrieving research reports",
"retrieving evidence", and "retrieving problems" since the dashboard
always needs them together:

```json
{
  "report": {
    "id": "...",
    "summary": "...",
    "businessModel": "...",
    "researchConfidence": 72,
    "unknowns": ["..."],
    "websiteAudit": {
      "overallScore": 58,
      "designScore": 65,
      "methodologyNote": "..."
    },
    "evidence": [
      { "statement": "...", "sourceUrl": "https://...", "sourceType": "WEBSITE_PAGE", "confidence": 90 }
    ],
    "problems": [
      {
        "statement": "...",
        "confidenceTier": "STRONG_INFERENCE",
        "confidence": 74,
        "evidence": [{ "evidence": { "statement": "...", "sourceUrl": "..." } }]
      }
    ]
  }
}
```

`report` is `null` if no research has been run yet for that company.

## Error conditions handled explicitly

| Scenario | Behavior |
|---|---|
| Company has no website | Research still runs; `ResearchReport.unknowns` and evidence reflect this; no `WebsiteAudit` row is created. |
| Website unreachable | One `Evidence` row records the fetch failure; audit/report proceed with reduced confidence rather than crashing. |
| No AI provider configured/reachable | Job fails immediately with a clear `errorMessage` pointing at `docs/cost-and-providers.md`; nothing fabricated. |
| AI call fails mid-pipeline | If it fails during problem discovery, the `ResearchReport`/`Evidence`/`WebsiteAudit` already written are **kept** (not rolled back) — only the job is marked `FAILED`, so the failed research is still visible on the lead page. |
| Retry | Creates a brand-new job and **re-runs the full pipeline from scratch** (website fetch included) — it does not resume from the failed stage. Simpler and correct today at low volume; worth optimizing to resume-from-stage if research becomes expensive enough (extra AI calls) to matter. Old job's record (including its error) stays in history via `GET /api/research?leadId=`. |
