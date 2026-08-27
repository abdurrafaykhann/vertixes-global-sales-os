import type { AIProvider } from "./ai-provider";
import { OllamaProvider } from "./ollama-provider";
import { OpenAIProvider } from "./openai-provider";
import { AnthropicProvider } from "./anthropic-provider";

export class NoAIProviderConfiguredError extends Error {
  constructor() {
    super(
      "No AI provider is configured. Free option: install Ollama (https://ollama.com), " +
        "run `ollama pull llama3.1`, and it will be used automatically with no API key. " +
        "Otherwise set OPENAI_API_KEY or ANTHROPIC_API_KEY. See docs/cost-and-providers.md.",
    );
    this.name = "NoAIProviderConfiguredError";
  }
}

/**
 * Free-first provider selection: an explicit AI_PROVIDER env var always
 * wins; otherwise prefer a reachable local Ollama instance (free,
 * self-hosted) over a configured paid API key. Callers never import
 * OpenAIProvider/AnthropicProvider/OllamaProvider directly — this is
 * the one place that decides which vendor actually runs.
 */
export async function getAIProvider(): Promise<AIProvider> {
  const explicit = process.env.AI_PROVIDER?.toLowerCase();

  if (explicit === "ollama") return new OllamaProvider();
  if (explicit === "openai") return new OpenAIProvider();
  if (explicit === "anthropic") return new AnthropicProvider();

  const ollama = new OllamaProvider();
  if (await ollama.isReachable()) return ollama;

  const openai = new OpenAIProvider();
  if (openai.isConfigured()) return openai;

  const anthropic = new AnthropicProvider();
  if (anthropic.isConfigured()) return anthropic;

  throw new NoAIProviderConfiguredError();
}
