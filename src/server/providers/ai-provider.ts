import { z, type ZodType } from "zod";

/**
 * Every AI call in the app goes through this interface. Business logic
 * (research, outreach, matching, ...) never imports a vendor SDK
 * directly — only a concrete provider below does. Swapping models or
 * vendors is a Settings change, not a code change.
 */
export type AITaskType =
  | "lead.qualify"
  | "research.summarize"
  | "problem.discover"
  | "website.audit"
  | "website.concept"
  | "solution.match"
  | "strategy.generate"
  | "outreach.generate"
  | "outreach.strategize"
  | "outreach.variants"
  | "outreach.qc"
  | "conversation.classify"
  | "conversation.respond"
  | "report.client_generate"
  | "command.parse";

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
}

export interface AIProviderMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AICompletionInput<T = unknown> {
  task: AITaskType;
  systemPrompt: string;
  messages: AIProviderMessage[];
  responseSchema?: ZodType<T>;
}

export interface AICompletionResult<T = unknown> {
  content: string;
  parsed?: T;
  model: string;
  usage: TokenUsage;
}

export interface AIProvider {
  readonly name: string;
  complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>>;
}

/**
 * A vendor's "JSON mode" (e.g. OpenAI/Groq's `response_format:
 * {type:"json_object"}`) only guarantees syntactically valid JSON — it
 * does NOT tell the model what field names to use. Confirmed by
 * testing: without this, Groq guessed plausible-but-wrong field names
 * (`companyName`/`claim` instead of the schema's `summary`/`statement`)
 * purely from prose instructions, and every field failed validation.
 * Ollama sidesteps this via its own native `format` (constrained
 * decoding) — this is the equivalent for providers that only take
 * prose: the real JSON Schema, spelled out, is unambiguous where prose
 * paraphrasing isn't.
 */
export function withSchemaInstruction<T>(systemPrompt: string, responseSchema?: ZodType<T>): string {
  if (!responseSchema) return systemPrompt;
  const schema = z.toJSONSchema(responseSchema as ZodType);
  return `${systemPrompt}\n\nRespond with a single JSON object matching EXACTLY this JSON Schema — use these exact field names, nesting, and types, and no other fields:\n${JSON.stringify(schema)}`;
}

/**
 * Some providers occasionally wrap JSON in a markdown code fence
 * despite instructions not to (observed with Anthropic in particular,
 * which has no native JSON mode to fall back on). Strips it before
 * parsing rather than letting JSON.parse throw on the fence markers.
 */
export function extractJson(content: string): unknown {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return JSON.parse((fenced ? fenced[1] : content).trim());
}

/**
 * Bounded retry-with-backoff for a rate-limited (429) or transient
 * (5xx) HTTP response — see docs/workflows.md §Error handling. Found
 * in production: Groq's free tier (8000 TPM) genuinely gets hit during
 * normal use, and every research run was failing outright on the
 * first 429 instead of retrying. Honors the vendor's own `Retry-After`
 * header or a "try again in Xs" hint in the error body when present
 * (Groq includes one), falling back to exponential backoff (1s, 2s,
 * 4s) otherwise. Never retries a non-retryable status (4xx other than
 * 429) — that's a real request problem, not a transient one.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options: { maxRetries?: number } = {},
): Promise<Response> {
  const maxRetries = options.maxRetries ?? 3;

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if (res.ok) return res;

    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= maxRetries) return res;

    const body = await res.clone().text();
    const retryAfterHeader = res.headers.get("retry-after");
    const hintedSeconds = body.match(/try again in ([\d.]+)s/i)?.[1];
    const waitMs = retryAfterHeader
      ? Number(retryAfterHeader) * 1000
      : hintedSeconds
        ? Number(hintedSeconds) * 1000
        : 1000 * 2 ** attempt;

    await new Promise((resolve) => setTimeout(resolve, Math.min(waitMs, 10000)));
  }
}

export class AIProviderNotConfiguredError extends Error {
  constructor(providerName: string) {
    super(
      `AI provider "${providerName}" is not configured. Add its API key in Settings → Integrations.`,
    );
    this.name = "AIProviderNotConfiguredError";
  }
}
