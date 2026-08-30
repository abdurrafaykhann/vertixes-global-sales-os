import { db } from "@/server/db";
import { getAppBaseUrl } from "@/lib/app-url";

export const N8N_WORKFLOW_WEBHOOKS = [
  {
    path: "lead-discovery",
    label: "Lead Discovery",
    status: "wired" as const,
    description: "Triggered from Campaigns when no synchronous lead provider is configured.",
  },
  {
    path: "research",
    label: "Company Research",
    status: "app-ready" as const,
    description: "Triggered from a lead's Research panel — falls back to running in-process until this workflow is built in n8n.",
  },
] as const;

export interface N8nConnectionResult {
  configured: boolean;
  reachable: boolean;
  baseUrl: string | null;
  error: string | null;
  checkedAt: string;
}

/**
 * Real reachability check (not just "is the env var set") — an HTTP
 * HEAD against the n8n base URL itself, distinct from checking any
 * specific webhook (which would 404/500 depending on payload/activation
 * state, not connectivity). Persists the result onto the `Integration`
 * (type N8N) row so status survives across requests without re-pinging
 * on every page load — see getN8nIntegrationStatus() for the read side.
 */
export async function checkN8nConnection(): Promise<N8nConnectionResult> {
  const baseUrl = process.env.N8N_BASE_URL ?? null;
  const secret = process.env.N8N_WEBHOOK_SECRET;
  const checkedAt = new Date();

  if (!baseUrl) {
    await db.integration.upsert({
      where: { type_name: { type: "N8N", name: "n8n (self-hosted)" } },
      create: { type: "N8N", name: "n8n (self-hosted)", status: "NOT_CONFIGURED", lastCheckedAt: checkedAt },
      update: { status: "NOT_CONFIGURED", lastCheckedAt: checkedAt, configJson: undefined },
    });
    return { configured: false, reachable: false, baseUrl: null, error: null, checkedAt: checkedAt.toISOString() };
  }

  let reachable = false;
  let error: string | null = null;
  try {
    const res = await fetch(baseUrl, { method: "GET", signal: AbortSignal.timeout(8000) });
    reachable = res.status < 500;
    if (!reachable) error = `n8n responded ${res.status}`;
  } catch (err) {
    error = err instanceof Error ? err.message : "Could not reach n8n.";
  }
  if (!secret) {
    error = error ? `${error}; N8N_WEBHOOK_SECRET is also unset` : "N8N_WEBHOOK_SECRET is unset — signed callbacks will be rejected";
  }

  await db.integration.upsert({
    where: { type_name: { type: "N8N", name: "n8n (self-hosted)" } },
    create: {
      type: "N8N",
      name: "n8n (self-hosted)",
      status: reachable ? "CONFIGURED" : "ERROR",
      lastCheckedAt: checkedAt,
      configJson: { baseUrl },
    },
    update: {
      status: reachable ? "CONFIGURED" : "ERROR",
      lastCheckedAt: checkedAt,
      configJson: { baseUrl },
    },
  });

  return { configured: true, reachable, baseUrl, error, checkedAt: checkedAt.toISOString() };
}

export async function getN8nIntegrationStatus() {
  const row = await db.integration.findUnique({
    where: { type_name: { type: "N8N", name: "n8n (self-hosted)" } },
  });
  return {
    row,
    baseUrl: process.env.N8N_BASE_URL ?? null,
    secretConfigured: Boolean(process.env.N8N_WEBHOOK_SECRET),
    callbackUrlPattern: `${getAppBaseUrl()}/api/workflows/[id]/callback`,
    webhooks: N8N_WORKFLOW_WEBHOOKS,
  };
}
