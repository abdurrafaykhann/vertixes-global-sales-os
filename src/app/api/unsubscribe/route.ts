import { parseUnsubscribeToken } from "@/server/services/compliance";
import { addSuppression } from "@/server/services/suppression";

/**
 * Public, unauthenticated by design: recipients are not users. Safety comes from the
 * signed token (HMAC over the address) — it can only unsubscribe the address it was
 * issued for, and cannot be forged without AUTH_SECRET.
 *
 * GET  → confirmation page only. It NEVER changes state, so email-security link
 *        scanners and prefetchers can't unsubscribe someone by "clicking" the link.
 * POST → performs the unsubscribe. Serves both the confirmation button and RFC 8058
 *        one-click (mail clients POST `List-Unsubscribe=One-Click` to the header URL).
 */

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
  "referrer-policy": "no-referrer",
};

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

function page(title: string, body: string, status = 200): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:30rem;margin:12vh auto;padding:0 1.25rem;color:#1f1a14;line-height:1.5}h1{font-size:1.35rem}button{font:inherit;padding:.6rem 1.1rem;border:1px solid #1f1a14;background:#1f1a14;color:#fff;border-radius:.4rem;cursor:pointer}p.muted{color:#5c5346;font-size:.9rem}</style></head><body>${body}</body></html>`;
  return new Response(html, { status, headers: HEADERS });
}

function invalid(): Response {
  return page(
    "Link not valid",
    `<h1>This unsubscribe link isn't valid</h1><p>It may be incomplete or have been altered. Reply to the email you received and ask to be removed, and we'll do it.</p>`,
    400,
  );
}

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("t");
  const email = parseUnsubscribeToken(token);
  if (!email) return invalid();
  return page(
    "Unsubscribe",
    `<h1>Unsubscribe</h1><p>Stop all further email to <strong>${escapeHtml(email)}</strong>?</p><form method="post" action="/api/unsubscribe?t=${encodeURIComponent(token as string)}"><button type="submit">Yes, unsubscribe me</button></form><p class="muted">You will not receive any more emails from us at this address.</p>`,
  );
}

export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get("t");
  const email = parseUnsubscribeToken(token);
  if (!email) return invalid();

  await addSuppression({ email, reason: "UNSUBSCRIBED", source: "unsubscribe-link" });
  return page(
    "Unsubscribed",
    `<h1>You've been unsubscribed</h1><p><strong>${escapeHtml(email)}</strong> will not receive any more emails from us.</p>`,
  );
}
