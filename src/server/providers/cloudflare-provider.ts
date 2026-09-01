import type {
  AICompletionInput,
  AICompletionResult,
  AIProvider,
} from "./ai-provider";
import { AIProviderNotConfiguredError, withSchemaInstruction, fetchWithRetry, extractJson } from "./ai-provider";

// Small, fast, low-Neuron-cost model — matters here since the free
// allocation (10,000 Neurons/day, confirmed live, resets daily) is
// shared across every model on the account, and larger models burn
// through it far faster.
const DEFAULT_MODEL = "@cf/meta/llama-3.1-8b-instruct";

/**
 * Cloudflare Workers AI (https://developers.cloudflare.com/workers-ai)
 * — genuinely free, no card required to create a Cloudflare account;
 * a card is only needed if you exceed the daily free allocation.
 * Needs two env vars (account-scoped API, not just a single key) —
 * independent quota from the other free providers, see
 * get-ai-provider.ts. Not OpenAI-compatible: wraps the response in
 * Cloudflare's standard {success, result, errors} API envelope, and
 * the generated text is a plain string at result.response rather than
 * choices[0].message.content.
 */
export class CloudflareProvider implements AIProvider {
  readonly name = "cloudflare";

  private get accountId() {
    return process.env.CLOUDFLARE_ACCOUNT_ID;
  }

  private get apiToken() {
    return process.env.CLOUDFLARE_API_TOKEN;
  }

  isConfigured(): boolean {
    return Boolean(this.accountId && this.apiToken);
  }

  async complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>> {
    if (!this.accountId || !this.apiToken) throw new AIProviderNotConfiguredError(this.name);

    const model = process.env.CLOUDFLARE_MODEL || DEFAULT_MODEL;
    const res = await fetchWithRetry(
      `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/ai/run/${model}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiToken}`,
        },
        body: JSON.stringify({
          messages: [
            { role: "system", content: withSchemaInstruction(input.systemPrompt, input.responseSchema) },
            ...input.messages,
          ],
        }),
      },
    );

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Cloudflare Workers AI request failed (${res.status}): ${body}`);
    }

    const data = await res.json();
    if (data.success === false) {
      throw new Error(`Cloudflare Workers AI request failed: ${JSON.stringify(data.errors)}`);
    }
    const content: string = data.result?.response ?? "";

    let parsed: T | undefined;
    if (input.responseSchema) {
      parsed = input.responseSchema.parse(extractJson(content));
    }

    return {
      content,
      parsed,
      model,
      usage: {
        promptTokens: data.result?.usage?.input_tokens ?? 0,
        completionTokens: data.result?.usage?.output_tokens ?? 0,
      },
    };
  }
}
