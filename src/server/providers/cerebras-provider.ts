import type {
  AICompletionInput,
  AICompletionResult,
  AIProvider,
} from "./ai-provider";
import { AIProviderNotConfiguredError, withSchemaInstruction, extractJson, fetchWithRetry } from "./ai-provider";

const DEFAULT_MODEL = "llama-3.3-70b";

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

    const res = await fetchWithRetry("https://api.cerebras.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: DEFAULT_MODEL,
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
      model: data.model ?? DEFAULT_MODEL,
      usage: {
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
      },
    };
  }
}
