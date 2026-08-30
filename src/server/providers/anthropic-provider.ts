import type {
  AICompletionInput,
  AICompletionResult,
  AIProvider,
} from "./ai-provider";
import { AIProviderNotConfiguredError, withSchemaInstruction, extractJson, fetchWithRetry } from "./ai-provider";

const DEFAULT_MODEL = "claude-sonnet-5";

export class AnthropicProvider implements AIProvider {
  readonly name = "anthropic";

  private get apiKey() {
    return process.env.ANTHROPIC_API_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>> {
    if (!this.apiKey) throw new AIProviderNotConfiguredError(this.name);

    const res = await fetchWithRetry("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: DEFAULT_MODEL,
        max_tokens: 4096,
        system: withSchemaInstruction(input.systemPrompt, input.responseSchema),
        messages: input.messages,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Anthropic request failed (${res.status}): ${body}`);
    }

    const data = await res.json();
    const content = data.content?.[0]?.text ?? "";

    let parsed: T | undefined;
    if (input.responseSchema) {
      parsed = input.responseSchema.parse(extractJson(content));
    }

    return {
      content,
      parsed,
      model: data.model ?? DEFAULT_MODEL,
      usage: {
        promptTokens: data.usage?.input_tokens ?? 0,
        completionTokens: data.usage?.output_tokens ?? 0,
      },
    };
  }
}
