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
      name: "Groq (cloud, free tier)",
      envVars: ["GROQ_API_KEY"],
      configured: has(process.env.GROQ_API_KEY),
      requiredFromPhase: "Phase 1 — free-first cloud fallback (works on serverless deploys)",
      cost: "free",
    },
    {
      type: "AI",
      name: "Cerebras (cloud, free tier)",
      envVars: ["CEREBRAS_API_KEY", "CEREBRAS_MODEL (optional, defaults to gpt-oss-120b)"],
      configured: has(process.env.CEREBRAS_API_KEY),
      requiredFromPhase: "Optional — additional free cloud fallback, independent rate limits from Groq",
      cost: "free",
    },
    {
      type: "AI",
      name: "Mistral (cloud, free tier)",
      envVars: ["MISTRAL_API_KEY", "MISTRAL_MODEL (optional, defaults to mistral-small-latest)"],
      configured: has(process.env.MISTRAL_API_KEY),
      requiredFromPhase: "Optional — additional free cloud fallback, independent rate limits from Groq",
      cost: "free",
    },
    {
      type: "AI",
      name: "Hugging Face (cloud, free tier)",
      envVars: ["HF_TOKEN", "HF_MODEL (optional, defaults to openai/gpt-oss-120b)"],
      configured: has(process.env.HF_TOKEN),
      requiredFromPhase: "Optional — additional free cloud fallback, independent rate limits from Groq",
      cost: "free",
    },
    {
      type: "AI",
      name: "Cloudflare Workers AI (cloud, free tier)",
      envVars: [
        "CLOUDFLARE_ACCOUNT_ID",
        "CLOUDFLARE_API_TOKEN",
        "CLOUDFLARE_MODEL (optional, defaults to @cf/meta/llama-3.1-8b-instruct)",
      ],
      configured: has(process.env.CLOUDFLARE_ACCOUNT_ID) && has(process.env.CLOUDFLARE_API_TOKEN),
      requiredFromPhase: "Optional — additional free cloud fallback, 10,000 free Neurons/day, resets daily",
      cost: "free",
    },
    {
      type: "AI",
      name: "Cohere (cloud, free tier)",
      envVars: ["COHERE_API_KEY", "COHERE_MODEL (optional, defaults to command-a)"],
      configured: has(process.env.COHERE_API_KEY),
      requiredFromPhase: "Optional — additional free cloud fallback, capped around 1,000 calls/month on the free tier",
      cost: "free",
    },
    {
      type: "AI",
      name: "Gemini (cloud, free tier)",
      envVars: ["GEMINI_API_KEY", "GEMINI_MODEL (optional, defaults to gemini-3.6-flash)"],
      configured: has(process.env.GEMINI_API_KEY),
      requiredFromPhase: "Optional — additional free cloud fallback, capped at just 20 requests/day on the free tier",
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
      type: "EMAIL",
      name: "IMAP (inbox monitoring)",
      envVars: ["IMAP_HOST (falls back to SMTP_HOST)", "IMAP_USER (falls back to SMTP_USER)", "IMAP_PASSWORD (falls back to SMTP_PASSWORD)"],
      configured:
        (has(process.env.IMAP_HOST) || has(process.env.SMTP_HOST)) &&
        (has(process.env.IMAP_USER) || has(process.env.SMTP_USER)) &&
        (has(process.env.IMAP_PASSWORD) || has(process.env.SMTP_PASSWORD)),
      requiredFromPhase: "Phase 7 — Conversation Intelligence",
      cost: "free",
    },
    {
      type: "LEADS",
      name: "Google Places (lead discovery)",
      envVars: ["GOOGLE_PLACES_API_KEY"],
      configured: has(process.env.GOOGLE_PLACES_API_KEY),
      requiredFromPhase: "Optional — better lead data quality, capped free monthly usage (see Settings)",
      cost: "paid",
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
      name: "Cal.com (booking link + webhook)",
      envVars: ["CAL_COM_BOOKING_URL", "CAL_COM_WEBHOOK_SECRET (for auto-synced bookings)"],
      configured: has(process.env.CAL_COM_BOOKING_URL),
      requiredFromPhase: "Meetings — free-first default, no paid API key needed",
      cost: "free",
    },
    {
      type: "CALENDAR",
      name: "Calendar (Google/Outlook sync — not implemented)",
      envVars: ["CALENDAR_PROVIDER", "CALENDAR_API_KEY"],
      configured: has(process.env.CALENDAR_API_KEY),
      requiredFromPhase: "Optional future upgrade — Cal.com covers Meetings today",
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
