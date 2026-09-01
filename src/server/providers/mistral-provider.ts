import type {
  AICompletionInput,
  AICompletionResult,
  AIProvider,
} from "./ai-provider";
import { AIProviderNotConfiguredError, withSchemaInstruction, extractJson, fetchWithRetry } from "./ai-provider";

// "-latest" is a stable alias Mistral keeps pointed at their current
// small model, rather than a dated version string that goes stale —
// deliberately avoiding the mistake made with Gemini/Cerebras's first
// hardcoded model ids (both were already deprecated).
const DEFAULT_MODEL = "mistral-small-latest";

/**
 * Mistral's free tier (La Plateforme, https://console.mistral.ai) — an
 * OpenAI-compatible chat completions API, no card required for the
 * free "Experiment" plan. Another independent free vendor in the
 * fallback chain — see get-ai-provider.ts.
 */
export class MistralProvider implements AIProvider {
  readonly name = "mistral";

  private get apiKey() {
    return process.env.MISTRAL_API_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>> {
    if (!this.apiKey) throw new AIProviderNotConfiguredError(this.name);

    const model = process.env.MISTRAL_MODEL || DEFAULT_MODEL;
    const res = await fetchWithRetry("https://api.mistral.ai/v1/chat/completions", {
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
      throw new Error(`Mistral request failed (${res.status}): ${body}`);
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
