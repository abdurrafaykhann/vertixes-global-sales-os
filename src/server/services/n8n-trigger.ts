import { getAppBaseUrl } from "@/lib/app-url";

/**
 * Fires a WorkflowRun's job at an n8n webhook — the "migrate to
 * n8n-triggerable without changing the public interface" half of
 * docs/workflows.md §n8n integration boundary. Every payload includes
 * `callbackUrl`, the exact `/api/workflows/[id]/callback` URL n8n
 * should POST status updates back to (signed with the same
 * N8N_WEBHOOK_SECRET this call itself is sent with).
 *
 * Returns false (never throws) whenever n8n isn't configured OR the
 * specific workflow isn't wired up there yet (e.g. a 404 because that
 * webhook path hasn't been built/activated) — callers use this to fall
 * back to the existing in-process executor, the same "app still works
 * before n8n is wired up" contract the doc describes for Phases 1-8.
 * A genuine network failure against a *configured* base URL is the one
 * case surfaced as a thrown error, since that likely means n8n itself
 * is down rather than just "this workflow isn't built yet".
 */
export async function triggerN8nWorkflow(
  webhookPath: string,
  jobId: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const baseUrl = process.env.N8N_BASE_URL;
  if (!baseUrl) return false;

  const secret = process.env.N8N_WEBHOOK_SECRET;
  const webhookUrl = `${baseUrl.replace(/\/+$/, "")}/webhook/${webhookPath}`;
  const callbackUrl = `${getAppBaseUrl()}/api/workflows/${jobId}/callback`;

  let res: Response;
  try {
    res = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(secret ? { "x-vertixes-webhook-secret": secret } : {}),
      },
      body: JSON.stringify({ jobId, callbackUrl, ...payload }),
    });
  } catch (err) {
    throw new Error(
      `Could not reach n8n at ${webhookUrl}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (res.status === 404) {
    // No workflow registered at this path yet — not an error, just
    // "not wired up in n8n for this step yet".
    return false;
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`n8n webhook responded ${res.status}: ${body.slice(0, 300)}`);
  }
  return true;
}
