import type {
  AICompletionInput,
  AICompletionResult,
  AIProvider,
} from "./ai-provider";
import { AIProviderNotConfiguredError, withSchemaInstruction, extractJson, fetchWithRetry } from "./ai-provider";

// Confirmed live: gemini-2.5-flash returns 404 for new API keys as of
// this writing — Google's error explicitly names gemini-3.6-flash as
// the replacement. GEMINI_MODEL env var overrides this if Google
// changes availability again before this constant gets updated.
const DEFAULT_MODEL = "gemini-3.6-flash";

/**
 * Google Gemini's free tier (https://aistudio.google.com/apikey) — no
 * card required. Uses the native Generative Language API rather than
 * the OpenAI-compatible endpoint since the latter doesn't support
 * structured JSON output the same way. Another independent free vendor
 * in the fallback chain — see get-ai-provider.ts.
 */
export class GeminiProvider implements AIProvider {
  readonly name = "gemini";

  private get apiKey() {
    return process.env.GEMINI_API_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>> {
    if (!this.apiKey) throw new AIProviderNotConfiguredError(this.name);

    const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
    const res = await fetchWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: withSchemaInstruction(input.systemPrompt, input.responseSchema) }],
          },
          contents: input.messages.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          })),
          generationConfig: input.responseSchema ? { responseMimeType: "application/json" } : undefined,
        }),
      },
    );

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Gemini request failed (${res.status}): ${body}`);
    }

    const data = await res.json();
    const content = data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";

    let parsed: T | undefined;
    if (input.responseSchema) {
      parsed = input.responseSchema.parse(extractJson(content));
    }

    return {
      content,
      parsed,
      model,
      usage: {
        promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
        completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
      },
    };
  }
}
