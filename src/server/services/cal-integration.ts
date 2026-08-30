import crypto from "crypto";
import { db } from "@/server/db";
import { logActivity } from "./activity";

export function getCalBookingUrl(): string | null {
  return process.env.CAL_COM_BOOKING_URL ?? null;
}

/**
 * Cal.com signs webhook payloads with HMAC-SHA256 over the raw request
 * body, sent in the `X-Cal-Signature-256` header as a hex digest —
 * verified the same way Stripe/GitHub-style webhook secrets are, using
 * a constant-time comparison so timing doesn't leak the secret.
 */
export function verifyCalWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
  const secret = process.env.CAL_COM_WEBHOOK_SECRET;
  if (!secret || !signatureHeader) return false;

  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const expectedBuf = Buffer.from(expected, "hex");
  const providedBuf = Buffer.from(signatureHeader, "hex");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

interface CalBookingPayload {
  triggerEvent: string;
  payload: {
    uid: string;
    title?: string;
    startTime?: string;
    endTime?: string;
    attendees?: { email: string; name?: string }[];
    organizer?: { email?: string };
  };
}

/**
 * Attributes a real Cal.com booking to a Lead/Company only when the
 * attendee's email matches an existing Contact — never guessed or
 * fuzzy-matched. An unmatched booking is still saved (it's a real
 * meeting), just without a CRM link, so nothing is silently dropped.
 */
export async function handleCalBookingEvent(event: CalBookingPayload) {
  const { triggerEvent, payload } = event;
  const attendee = payload.attendees?.[0];

  if (triggerEvent === "BOOKING_CANCELLED") {
    if (payload.uid) {
      await db.meeting.updateMany({
        where: { externalBookingId: payload.uid },
        data: { status: "CANCELLED" },
      });
    }
    return { handled: true, action: "cancelled" as const };
  }

  if (triggerEvent !== "BOOKING_CREATED" && triggerEvent !== "BOOKING_RESCHEDULED") {
    return { handled: false, action: "ignored" as const };
  }

  const contact = attendee?.email
    ? await db.contact.findFirst({ where: { email: { equals: attendee.email, mode: "insensitive" } } })
    : null;
  const lead = contact
    ? await db.lead.findFirst({ where: { companyId: contact.companyId }, orderBy: { createdAt: "desc" } })
    : null;

  const data = {
    companyId: contact?.companyId,
    leadId: lead?.id,
    source: "CAL_COM" as const,
    status: "SCHEDULED" as const,
    title: payload.title ?? "Meeting",
    scheduledFor: payload.startTime ? new Date(payload.startTime) : undefined,
    durationMinutes:
      payload.startTime && payload.endTime
        ? Math.round((new Date(payload.endTime).getTime() - new Date(payload.startTime).getTime()) / 60000)
        : undefined,
    attendeeEmail: attendee?.email,
    attendeeName: attendee?.name,
  };

  const meeting = await db.meeting.upsert({
    where: { externalBookingId: payload.uid },
    create: { externalBookingId: payload.uid, ...data },
    update: data,
  });

  if (contact) {
    await logActivity({
      companyId: contact.companyId,
      leadId: lead?.id,
      type: "MEETING_BOOKED",
      message: `Meeting booked via Cal.com${payload.title ? `: ${payload.title}` : ""}${
        payload.startTime ? ` for ${new Date(payload.startTime).toLocaleString()}` : ""
      }.`,
    });
    if (lead && !["MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"].includes(lead.status)) {
      await db.lead.update({ where: { id: lead.id }, data: { status: "MEETING" } });
    }
  }

  return { handled: true, action: "booked" as const, meetingId: meeting.id, matched: Boolean(contact) };
}
