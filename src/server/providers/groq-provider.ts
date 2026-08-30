import type {
  AICompletionInput,
  AICompletionResult,
  AIProvider,
} from "./ai-provider";
import { AIProviderNotConfiguredError, withSchemaInstruction, extractJson, fetchWithRetry } from "./ai-provider";

const DEFAULT_MODEL = "openai/gpt-oss-120b";

/**
 * Groq's free tier (https://console.groq.com) — an OpenAI-compatible
 * chat completions API, used as the cloud fallback when Ollama isn't
 * reachable (e.g. a Vercel deployment can't reach a local Ollama
 * instance). Free-first: no card required for the free tier.
 */
export class GroqProvider implements AIProvider {
  readonly name = "groq";

  private get apiKey() {
    return process.env.GROQ_API_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>> {
    if (!this.apiKey) throw new AIProviderNotConfiguredError(this.name);

    const res = await fetchWithRetry("https://api.groq.com/openai/v1/chat/completions", {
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
      throw new Error(`Groq request failed (${res.status}): ${body}`);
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
