import type {
  AICompletionInput,
  AICompletionResult,
  AIProvider,
} from "./ai-provider";
import { AIProviderNotConfiguredError, withSchemaInstruction, extractJson, fetchWithRetry } from "./ai-provider";

// "command-a" is a stable, undated alias Cohere keeps pointed at their
// current flagship model — same reasoning as Mistral's "-latest".
const DEFAULT_MODEL = "command-a";

/**
 * Cohere's free "Trial" API key (https://dashboard.cohere.com/api-keys)
 * — no card required, capped around 1,000 calls/month and 20 req/min,
 * so it's a modest addition, not a primary layer. Not OpenAI-compatible
 * (v2 Chat API has its own request/response shape — messages array is
 * the same, but the response nests text under message.content[].text
 * rather than choices[0].message.content). Independent quota from the
 * other free providers — see get-ai-provider.ts.
 */
export class CohereProvider implements AIProvider {
  readonly name = "cohere";

  private get apiKey() {
    return process.env.COHERE_API_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>> {
    if (!this.apiKey) throw new AIProviderNotConfiguredError(this.name);

    const model = process.env.COHERE_MODEL || DEFAULT_MODEL;
    const res = await fetchWithRetry("https://api.cohere.com/v2/chat", {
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
        stream: false,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Cohere request failed (${res.status}): ${body}`);
    }

    const data = await res.json();
    const content: string = (data.message?.content ?? [])
      .filter((part: { type?: string }) => part.type === "text")
      .map((part: { text?: string }) => part.text ?? "")
      .join("");

    let parsed: T | undefined;
    if (input.responseSchema) {
      parsed = input.responseSchema.parse(extractJson(content));
    }

    return {
      content,
      parsed,
      model,
      usage: {
        promptTokens: data.usage?.tokens?.input_tokens ?? 0,
        completionTokens: data.usage?.tokens?.output_tokens ?? 0,
      },
    };
  }
}
