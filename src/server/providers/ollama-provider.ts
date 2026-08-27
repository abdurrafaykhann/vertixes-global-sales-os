import { z } from "zod";
import type {
  AICompletionInput,
  AICompletionResult,
  AIProvider,
} from "./ai-provider";

const DEFAULT_BASE_URL = "http://localhost:11434";
const DEFAULT_MODEL = "llama3.1";
// Generous timeout: these run as background pipeline stages, not a
// synchronous user wait, and CPU-only local inference on a small model
// can genuinely take several minutes per call for longer schemas.
const REQUEST_TIMEOUT_MS = 12 * 60 * 1000;

/**
 * Free, self-hosted AI provider — talks to a local Ollama server
 * (https://ollama.com), no API key and no per-token cost. This is the
 * free-first default: install Ollama, pull a model (`ollama pull
 * llama3.1`), and set AI_PROVIDER=ollama. Quality is lower than a
 * frontier hosted model, so OpenAI/Anthropic remain available as
 * configurable, swappable upgrades — see docs/cost-and-providers.md.
 */
export class OllamaProvider implements AIProvider {
  readonly name = "ollama";

  private get baseUrl() {
    return process.env.OLLAMA_BASE_URL || DEFAULT_BASE_URL;
  }

  private get model() {
    return process.env.OLLAMA_MODEL || DEFAULT_MODEL;
  }

  async isReachable(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(1500),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>> {
    // Ollama supports constrained decoding: passing a real JSON Schema
    // (not just the string "json") makes the model grammar-restricted
    // to that shape, which matters a lot for small local models that
    // otherwise drift from a requested structure.
    const format = input.responseSchema
      ? z.toJSONSchema(input.responseSchema as z.ZodType)
      : undefined;

    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: JSON.stringify({
        model: this.model,
        stream: false,
        format,
        messages: [
          { role: "system", content: input.systemPrompt },
          ...input.messages,
        ],
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `Ollama request failed (${res.status}): ${body}. Is Ollama running at ${this.baseUrl}?`,
      );
    }

    const data = await res.json();
    const content = data.message?.content ?? "";

    let parsed: T | undefined;
    if (input.responseSchema) {
      parsed = input.responseSchema.parse(JSON.parse(content));
    }

    return {
      content,
      parsed,
      model: this.model,
      usage: {
        promptTokens: data.prompt_eval_count ?? 0,
        completionTokens: data.eval_count ?? 0,
      },
    };
  }
}
