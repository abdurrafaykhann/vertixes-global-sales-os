import type { AICompletionInput, AICompletionResult, AIProvider } from "./ai-provider";
import { OllamaProvider } from "./ollama-provider";
import { GroqProvider } from "./groq-provider";
import { CerebrasProvider } from "./cerebras-provider";
import { MistralProvider } from "./mistral-provider";
import { HuggingFaceProvider } from "./huggingface-provider";
import { CloudflareProvider } from "./cloudflare-provider";
import { CohereProvider } from "./cohere-provider";
import { GeminiProvider } from "./gemini-provider";
import { OpenAIProvider } from "./openai-provider";
import { AnthropicProvider } from "./anthropic-provider";
import { instrumentProvider } from "@/server/services/ai-runs";

export class NoAIProviderConfiguredError extends Error {
  constructor() {
    super(
      "No AI provider is configured. Free options: install Ollama (https://ollama.com) for local use, " +
        "run `ollama pull llama3.1`, and it will be used automatically with no API key — or set GROQ_API_KEY, " +
        "CEREBRAS_API_KEY, MISTRAL_API_KEY, HF_TOKEN, CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN, " +
        "COHERE_API_KEY, or GEMINI_API_KEY for a free cloud provider that also works on serverless " +
        "deployments. Otherwise set OPENAI_API_KEY or ANTHROPIC_API_KEY. See docs/cost-and-providers.md.",
    );
    this.name = "NoAIProviderConfiguredError";
  }
}

/**
 * Wraps an ordered list of providers and, on a single complete() call,
 * tries each in turn — moving to the next only if the current one
 * throws. This is real per-call failover, not just a static pick: if
 * Groq's free-tier rate limit (see fetchWithRetry's backoff comment) is
 * exhausted mid-batch, that ONE call falls through to Cerebras or
 * Gemini instead of failing the whole bulk job. Every configured
 * provider is tried before giving up.
 */
class FallbackAIProvider implements AIProvider {
  readonly name: string;

  constructor(private readonly candidates: AIProvider[]) {
    this.name = `fallback(${candidates.map((c) => c.name).join(" -> ")})`;
  }

  async complete<T = unknown>(input: AICompletionInput<T>): Promise<AICompletionResult<T>> {
    // Every provider's failure is kept, not just the last one — a
    // fallback chain that only surfaces its final error hides WHY the
    // earlier providers didn't rescue the call (a real config bug looks
    // identical to "all rate-limited" otherwise). Confirmed live: this
    // was the only way to tell Cerebras was actually being reached.
    const failures: string[] = [];
    for (const provider of this.candidates) {
      try {
        return await provider.complete(input);
      } catch (err) {
        failures.push(`${provider.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    throw new Error(`All configured AI providers failed —\n${failures.join("\n")}`);
  }
}

/**
 * Free-first provider selection: an explicit AI_PROVIDER env var pins
 * to exactly one vendor (no fallback — useful for testing a specific
 * provider). Otherwise, build an ordered list of every reachable/
 * configured provider — a reachable local Ollama first (free,
 * self-hosted), then whichever free cloud providers are configured (in
 * order: Groq, Cerebras, Mistral, Hugging Face, Cloudflare Workers AI,
 * Cohere, Gemini — Cohere and Gemini last among the free ones since
 * their free tiers are the stingiest confirmed here: Cohere ~1,000
 * calls/month, Gemini just 20 requests/day), then paid keys last — and wrap them
 * in FallbackAIProvider so ONE call automatically tries the next
 * provider if the current one fails (rate limit, outage, etc.), instead
 * of failing outright. Callers never import a vendor class directly —
 * this is the one place that decides which vendor(s) actually run.
 */
export async function getAIProvider(): Promise<AIProvider> {
  const explicit = process.env.AI_PROVIDER?.toLowerCase();

  if (explicit === "ollama") return instrumentProvider(new OllamaProvider());
  if (explicit === "groq") return instrumentProvider(new GroqProvider());
  if (explicit === "cerebras") return instrumentProvider(new CerebrasProvider());
  if (explicit === "mistral") return instrumentProvider(new MistralProvider());
  if (explicit === "huggingface") return instrumentProvider(new HuggingFaceProvider());
  if (explicit === "cloudflare") return instrumentProvider(new CloudflareProvider());
  if (explicit === "cohere") return instrumentProvider(new CohereProvider());
  if (explicit === "gemini") return instrumentProvider(new GeminiProvider());
  if (explicit === "openai") return instrumentProvider(new OpenAIProvider());
  if (explicit === "anthropic") return instrumentProvider(new AnthropicProvider());

  const candidates: AIProvider[] = [];

  const ollama = new OllamaProvider();
  if (await ollama.isReachable()) candidates.push(ollama);

  const groq = new GroqProvider();
  if (groq.isConfigured()) candidates.push(groq);

  const cerebras = new CerebrasProvider();
  if (cerebras.isConfigured()) candidates.push(cerebras);

  const mistral = new MistralProvider();
  if (mistral.isConfigured()) candidates.push(mistral);

  const huggingface = new HuggingFaceProvider();
  if (huggingface.isConfigured()) candidates.push(huggingface);

  const cloudflare = new CloudflareProvider();
  if (cloudflare.isConfigured()) candidates.push(cloudflare);

  const cohere = new CohereProvider();
  if (cohere.isConfigured()) candidates.push(cohere);

  const gemini = new GeminiProvider();
  if (gemini.isConfigured()) candidates.push(gemini);

  const openai = new OpenAIProvider();
  if (openai.isConfigured()) candidates.push(openai);

  const anthropic = new AnthropicProvider();
  if (anthropic.isConfigured()) candidates.push(anthropic);

  if (candidates.length === 0) throw new NoAIProviderConfiguredError();
  const instrumented = candidates.map(instrumentProvider);
  if (instrumented.length === 1) return instrumented[0];
  return new FallbackAIProvider(instrumented);
}
