import { NextResponse } from "next/server";
import { verifyCalWebhookSignature, handleCalBookingEvent } from "@/server/services/cal-integration";

/**
 * Receives real booking events from Cal.com (Settings → Webhooks in the
 * Cal.com dashboard, pointed at this URL with a shared secret) — see
 * server/services/cal-integration.ts. Verified via HMAC-SHA256 over
 * the raw body, so the body must be read as text first (not
 * req.json()) before the signature can be checked.
 */
export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-cal-signature-256");

  if (!verifyCalWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const result = await handleCalBookingEvent(event);
  return NextResponse.json(result, { status: 200 });
}
