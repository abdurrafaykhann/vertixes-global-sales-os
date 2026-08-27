import type { ZodType } from "zod";

/**
 * Every AI call in the app goes through this interface. Business logic
 * (research, outreach, matching, ...) never imports a vendor SDK
 * directly — only a concrete provider below does. Swapping models or
 * vendors is a Settings change, not a code change.
 */
export type AITaskType =
  | "research.summarize"
  | "problem.discover"
  | "website.audit"
  | "website.concept"
  | "solution.match"
  | "strategy.generate"
  | "outreach.generate"
  | "conversation.classify"
  | "conversation.respond"
  | "report.client_generate";

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
}

export interface AIProviderMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AICompletionInput<T = unknown> {
  task: AITaskType;
  systemPrompt: string;
  messages: AIProviderMessage[];
  responseSchema?: ZodType<T>;
}

export interface AICompletionResult<T = unknown> {
  content: string;
  parsed?: T;
  model: string;
  usage: TokenUsage;
}

export interface AIProvider {
  readonly name: string;
  complete<T = unknown>(
    input: AICompletionInput<T>,
  ): Promise<AICompletionResult<T>>;
}

export class AIProviderNotConfiguredError extends Error {
  constructor(providerName: string) {
    super(
      `AI provider "${providerName}" is not configured. Add its API key in Settings → Integrations.`,
    );
    this.name = "AIProviderNotConfiguredError";
  }
}
