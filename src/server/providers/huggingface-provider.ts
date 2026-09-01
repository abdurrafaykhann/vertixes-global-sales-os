import type {
  AICompletionInput,
  AICompletionResult,
  AIProvider,
} from "./ai-provider";
import { AIProviderNotConfiguredError, withSchemaInstruction, extractJson, fetchWithRetry } from "./ai-provider";

const DEFAULT_MODEL = "openai/gpt-oss-120b";

/**
 * Hugging Face Inference Providers (https://huggingface.co/docs/inference-providers)
 * — a single free-tier token routes to whichever underlying inference
 * vendor is fastest for the model, via an OpenAI-compatible endpoint.
 * No card required. Independent quota from Groq/Cerebras/Mistral/
 * Gemini — another layer in the fallback chain, see get-ai-provider.ts.
 */
export class HuggingFaceProvider implements AIProvider {
  readonly name = "huggingface";

  private get apiKey() {
    return process.env.HF_TOKEN;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>> {
    if (!this.apiKey) throw new AIProviderNotConfiguredError(this.name);

    const model = process.env.HF_MODEL || DEFAULT_MODEL;
    const res = await fetchWithRetry("https://router.huggingface.co/v1/chat/completions", {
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
      throw new Error(`Hugging Face request failed (${res.status}): ${body}`);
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
