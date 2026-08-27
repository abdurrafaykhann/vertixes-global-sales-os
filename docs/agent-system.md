# Agent System — Vertixes Global AI Sales & Agency OS

Two different meanings of "agent" exist in this product — kept distinct
throughout the docs and code:

1. **AI Agents** (this document): the reasoning components inside the
   platform (Research Agent, Problem Discovery Agent, etc.).
2. **Inventory Agents** (`Agent` table): the AI products/automations
   Vertixes Global *sells* to clients. Unrelated to #1 except that
   Inventory Agents are the output the Solution Matching AI Agent
   recommends.

## AI provider abstraction

```ts
interface AIProvider {
  complete(input: {
    task: AITaskType;          // e.g. "research.summarize", "outreach.generate"
    systemPrompt: string;
    messages: { role: "user" | "assistant"; content: string }[];
    responseSchema?: ZodSchema; // for structured JSON output
  }): Promise<{ content: string; model: string; usage: TokenUsage }>;
}
```

Concrete adapters (`OpenAIProvider`, `AnthropicProvider`, ...) implement
this. `Settings` maps each `AITaskType` to a configured provider+model, so
research can use one model and outreach copy another. No business logic
imports a vendor SDK directly — only the adapter does.

## The pipeline agents

Each is a **service module + prompt template + Zod output schema**, not a
standalone microservice. They run as steps inside a `WorkflowRun` (see
`workflows.md`), invoked either from the app directly or triggered via
n8n for long-running/background execution.

### 1. Business Research Agent — implemented (Phase 4)
Input: Company + fetched public pages (homepage plus up to 2 linked
About/Contact/Services pages, fetched directly by
`server/providers/website-analyzer.ts` — no scraping API).
Output: `ResearchReport` (summary, business model, services, target
customers, industry notes, observed processes, technology, customer
experience, automation opportunities) + `researchConfidence` (0–100) +
`Evidence` rows for every claim, each with a real `sourceUrl`.
Hard rule (enforced in the prompt and by the `unknowns` field on the
schema): every field must cite what was actually fetched; anything not
determinable goes in `unknowns` rather than being guessed. If no
website exists or it's unreachable, the report says so explicitly.
Runs via the free-first `AIProvider` (`getAIProvider()` — Ollama first,
paid providers only if explicitly configured).

### 2. Problem Discovery Agent — implemented (Phase 4)
Input: `ResearchReport` + the full numbered `Evidence` list collected
during research (the AI can only cite evidence by index — it cannot
introduce evidence that wasn't actually collected).
Output: zero or more `Problem` rows, each with statement, whyItMatters,
potentialImpact, confidence, and a `confidenceTier` of
`CONFIRMED_OBSERVATION` / `STRONG_INFERENCE` / `WEAK_INFERENCE`, linked
to the specific `Evidence` rows that support it via `ProblemEvidence`.
Hard rule: **never invent a problem to justify a sale.** The prompt
instructs an empty `problems` array when no problem is well-supported,
and this has been observed in practice (see implementation-plan.md
Phase 4 verification notes).

### 3. Website Audit Engine — implemented (Phase 4)
Input: statically-fetched HTML of the homepage + up to 2 linked pages
(`analyzeWebsite()` in `website-analyzer.ts`) — **not** a headless
browser or Lighthouse; this is a deliberate free-first, no-extra-deps
choice.
Output: `WebsiteAudit` with 8 category scores computed by deterministic
code-level heuristics from concrete signals (viewport meta tag,
contact methods found, meta description, image alt-text coverage,
response time, HTTPS, detected third-party scripts, trust keywords) —
never by asking the AI to "guess" a score. Every result carries a
`methodologyNote` stating exactly what was and wasn't checked (e.g. no
real mobile-render test, no Lighthouse performance trace), so the
system never claims to have performed a check it didn't.

### 4. Website Concept Generator
Input: `ResearchReport` (+ `WebsiteAudit` if one exists).
Output: `WebsiteConcept` — a realistic redesign/new-site mockup built
from the company's real name, industry, and services (never lorem
ipsum). Rendered to a private preview URL (Storage provider).
Runs only when Website Opportunity is `HIGH`/`MEDIUM`, or no website
exists.

### 5. Solution Matching Agent
Input: `ResearchReport` + `Problem`s + `WebsiteAudit` + full `Agent`
inventory.
Output: ranked `SolutionMatch` rows, each with a `matchScore` and a
`reasoning` string that names the specific problem it solves, why the
required integrations are feasible, and industry fit. Alternatives are
kept, not discarded.

### 6. Sales Strategy Agent
Input: `ResearchReport`, top `Problem`s, top `SolutionMatch`, industry,
`CaseStudy` set, available demos.
Output: `SalesStrategy` (primary pain point, sales angle, value prop,
recommended offer, best CTA, anticipated objections + responses).
Hard rule: no generic sales boilerplate — every field must reference
something from the research, not a template phrase.

### 7. Outreach Agent
Input: `SalesStrategy` + `Opportunity` + relevant `CaseStudy` + channel
(email/LinkedIn) + message type (initial/follow-up).
Output: `Outreach` draft (`status = DRAFT` → `PENDING_APPROVAL`).
Hard rule: banned-phrase filter (see `workflows.md` §15) runs on every
draft before it reaches the approval queue.

### 8. Conversation / AI Sales Agent
Input: full `Conversation` + `Message` history + `Opportunity` context +
approved `CaseStudy` claims + `Agent` inventory.
Output: intent classification, sentiment, recommended reply (drafted,
not auto-sent above Level 2 autonomy).
Hard rules (non-negotiable, enforced in code, not just prompted):
- Never fabricates case studies, customers, or results — can only cite
  rows already in `CaseStudy.approvedClaims`.
- Never invents or changes pricing — pricing is pulled from `Agent`
  records only.
- Never makes legal claims or commitments outside `Settings`-defined
  rules.
- Any reply where confidence < the configured `escalationThreshold`,
  or that touches pricing/legal/contract topics, is escalated to a
  human instead of sent.

## Escalation & autonomy levels

Implements `workflows.md` §38 (Human-in-the-Loop levels). Stored as a
`Settings` value (`autonomyLevel`, 1–5) evaluated per action:

| Level | AI does | Human does |
|---|---|---|
| 1 (default) | Research + recommend | Approves every outbound message |
| 2 | + drafts follow-ups | Approves outreach + follow-ups |
| 3 | + sends low-risk follow-ups automatically | Handles substantive conversations |
| 4 | + handles routine sales conversation replies | Handles qualified/high-value prospects |
| 5 | Full pipeline autonomy | Reviews via Activity Center / audit log |

Every automated action, regardless of level, writes an `AuditLog` row.

## Prompting conventions

- Every agent's system prompt embeds: (a) the hard rules above relevant
  to it, (b) an explicit instruction to output *only* the Zod-validated
  JSON schema, (c) an instruction to mark uncertain fields with a
  confidence value rather than asserting them.
- Structured outputs are validated with Zod on the way back from the
  `AIProvider`; a failed parse triggers one retry with an error-repair
  prompt, then marks the `WorkflowRun` step `FAILED` (never silently
  fabricated fallback content).
