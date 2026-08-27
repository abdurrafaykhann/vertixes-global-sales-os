export interface IntegrationStatusRow {
  type: string;
  name: string;
  envVars: string[];
  configured: boolean;
  requiredFromPhase: string;
  cost: "free" | "paid";
}

/**
 * Reads env vars only to report configured/not-configured — never
 * returns secret values to the caller. Ollama's reachability isn't
 * checked here (would require an async network call on every page
 * load); it shows as configured based on intent to use it, and the
 * factory in get-ai-provider.ts does the real reachability check.
 */
export function getIntegrationStatuses(): IntegrationStatusRow[] {
  const has = (v: string | undefined) => Boolean(v && v.length > 0);

  return [
    {
      type: "AI",
      name: "Ollama (local, free)",
      envVars: ["OLLAMA_BASE_URL (optional, defaults to localhost:11434)"],
      configured: process.env.AI_PROVIDER === "ollama",
      requiredFromPhase: "Phase 1 — free-first default",
      cost: "free",
    },
    {
      type: "AI",
      name: "OpenAI",
      envVars: ["OPENAI_API_KEY"],
      configured: has(process.env.OPENAI_API_KEY),
      requiredFromPhase: "Phase 1 — optional paid upgrade",
      cost: "paid",
    },
    {
      type: "AI",
      name: "Anthropic",
      envVars: ["ANTHROPIC_API_KEY"],
      configured: has(process.env.ANTHROPIC_API_KEY),
      requiredFromPhase: "Phase 1 — optional paid upgrade",
      cost: "paid",
    },
    {
      type: "EMAIL",
      name: "SMTP",
      envVars: ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"],
      configured:
        has(process.env.SMTP_HOST) &&
        has(process.env.SMTP_USER) &&
        has(process.env.SMTP_PASSWORD),
      requiredFromPhase: "Phase 6 — Outreach",
      cost: "free",
    },
    {
      type: "N8N",
      name: "n8n (self-hosted)",
      envVars: ["N8N_BASE_URL", "N8N_WEBHOOK_SECRET"],
      configured:
        has(process.env.N8N_BASE_URL) && has(process.env.N8N_WEBHOOK_SECRET),
      requiredFromPhase: "Phase 9 — n8n",
      cost: "free",
    },
    {
      type: "STORAGE",
      name: "Object storage",
      envVars: ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"],
      configured:
        process.env.STORAGE_PROVIDER === "local" ||
        (has(process.env.S3_BUCKET) && has(process.env.S3_ACCESS_KEY_ID)),
      requiredFromPhase: "Phase 4 / 8 — Research, Website Concepts",
      cost: process.env.STORAGE_PROVIDER === "local" ? "free" : "paid",
    },
    {
      type: "CALENDAR",
      name: "Calendar",
      envVars: ["CALENDAR_PROVIDER", "CALENDAR_API_KEY"],
      configured: has(process.env.CALENDAR_API_KEY),
      requiredFromPhase: "Phase 7 — Meetings",
      cost: "free",
    },
    {
      type: "OTHER",
      name: "Client report CTA",
      envVars: ["CLIENT_REPORT_CTA_URL", "CLIENT_REPORT_CTA_LABEL"],
      configured: has(process.env.CLIENT_REPORT_CTA_URL),
      requiredFromPhase: "Phase 4 — Client Reports",
      cost: "free",
    },
  ];
}
