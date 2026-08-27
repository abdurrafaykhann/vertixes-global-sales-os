export interface IntegrationStatusRow {
  type: string;
  name: string;
  envVars: string[];
  configured: boolean;
  requiredFromPhase: string;
}

/**
 * Reads env vars only to report configured/not-configured — never
 * returns secret values to the caller.
 */
export function getIntegrationStatuses(): IntegrationStatusRow[] {
  const has = (v: string | undefined) => Boolean(v && v.length > 0);

  return [
    {
      type: "AI",
      name: "OpenAI",
      envVars: ["OPENAI_API_KEY"],
      configured: has(process.env.OPENAI_API_KEY),
      requiredFromPhase: "Phase 1",
    },
    {
      type: "AI",
      name: "Anthropic",
      envVars: ["ANTHROPIC_API_KEY"],
      configured: has(process.env.ANTHROPIC_API_KEY),
      requiredFromPhase: "Phase 1",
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
    },
    {
      type: "N8N",
      name: "n8n",
      envVars: ["N8N_BASE_URL", "N8N_WEBHOOK_SECRET"],
      configured:
        has(process.env.N8N_BASE_URL) && has(process.env.N8N_WEBHOOK_SECRET),
      requiredFromPhase: "Phase 9 — n8n",
    },
    {
      type: "STORAGE",
      name: "Object storage",
      envVars: ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"],
      configured:
        process.env.STORAGE_PROVIDER === "local" ||
        (has(process.env.S3_BUCKET) && has(process.env.S3_ACCESS_KEY_ID)),
      requiredFromPhase: "Phase 4 / 8 — Research, Website Concepts",
    },
    {
      type: "CALENDAR",
      name: "Calendar",
      envVars: ["CALENDAR_PROVIDER", "CALENDAR_API_KEY"],
      configured: has(process.env.CALENDAR_API_KEY),
      requiredFromPhase: "Phase 7 — Meetings",
    },
  ];
}
