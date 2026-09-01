import type {
  AICompletionInput,
  AICompletionResult,
  AIProvider,
} from "./ai-provider";
import { AIProviderNotConfiguredError, withSchemaInstruction, extractJson, fetchWithRetry } from "./ai-provider";

// Confirmed live: llama-3.3-70b returns 404 model_not_found — Cerebras
// deprecated it Feb 2026. Current public-endpoint models are just
// gpt-oss-120b and gemma-4-31b as of this writing; CEREBRAS_MODEL env
// var overrides this if that changes again before this constant does.
const DEFAULT_MODEL = "gpt-oss-120b";

/**
 * Cerebras's free tier (https://cloud.cerebras.ai) — an OpenAI-compatible
 * chat completions API, no card required. Another free cloud option in
 * the fallback chain alongside Groq: different vendor, different rate
 * limits, so a burst that exhausts Groq's free-tier quota doesn't have
 * to stall a whole bulk run — see get-ai-provider.ts.
 */
export class CerebrasProvider implements AIProvider {
  readonly name = "cerebras";

  private get apiKey() {
    return process.env.CEREBRAS_API_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>> {
    if (!this.apiKey) throw new AIProviderNotConfiguredError(this.name);

    const model = process.env.CEREBRAS_MODEL || DEFAULT_MODEL;
    const res = await fetchWithRetry("https://api.cerebras.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: withSchemaInstruction(input.systemPrompt, input.responseSchema) },
          ...input.messages,
        ],
        response_format: input.responseSchema
          ? { type: "json_object" }
          : undefined,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Cerebras request failed (${res.status}): ${body}`);
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content ?? "";

    let parsed: T | undefined;
    if (input.responseSchema) {
      parsed = input.responseSchema.parse(extractJson(content));
    }

    return {
      content,
      parsed,
      model: data.model ?? model,
      usage: {
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
      },
    };
  }
}
