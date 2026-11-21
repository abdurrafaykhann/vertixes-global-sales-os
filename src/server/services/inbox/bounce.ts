import { db } from "@/server/db";
import { normalizeEmail } from "@/lib/normalize";
import { logActivity } from "../activity";
import { audit } from "../audit";
import { stopFollowUpsForOutreach } from "../conversations";
import { addSuppression } from "../suppression";

export type BounceAction = "suppressed" | "recorded" | "unlinked";

export interface BounceInput {
  outreachId: string | null;
  recipient: string | null;
  status: string | null;
  /** true = permanent, false = temporary, null = the report didn't say. */
  permanent: boolean | null;
  reason: string;
}

/**
 * What a delivery-failure report changes.
 *
 *  - Permanent failure for an address we really emailed: add it to the do-not-contact list (so SendGate
 *    refuses it from now on), record the bounce on the outreach, and stop its scheduled follow-ups.
 *  - Temporary or unclear failure: record it and change nothing else. A full mailbox is not a dead address,
 *    and a wrong "hard bounce" would permanently silence a good lead.
 *  - A bounce we can't tie to something we sent changes nothing at all. Anyone can email a fake "bounce",
 *    and it must not be able to suppress an arbitrary address.
 */
export async function applyBounce(input: BounceInput): Promise<{ action: BounceAction }> {
  if (!input.outreachId) return { action: "unlinked" };
  const outreach = await db.outreach.findUnique({
    where: { id: input.outreachId },
    include: { company: { include: { contacts: { select: { email: true } } } } },
  });
  if (!outreach) return { action: "unlinked" };

  const recipient = normalizeEmail(input.recipient);
  const isOurContact = Boolean(recipient) && outreach.company.contacts.some((c) => normalizeEmail(c.email) === recipient);
  const label = recipient ?? "an address";

  if (input.permanent === true && recipient && isOurContact) {
    await addSuppression({
      email: recipient,
      reason: "BOUNCED_HARD",
      source: "bounce",
      note: `Permanent delivery failure${input.status ? ` (${input.status})` : ""}: ${input.reason}`,
    });
    await db.outreach.update({ where: { id: outreach.id }, data: { bouncedAt: new Date(), bounceReason: `${input.status ?? "permanent failure"} for ${recipient}` } });
    await stopFollowUpsForOutreach(outreach.id, `Email to ${recipient} bounced permanently.`);
    await logActivity({
      companyId: outreach.companyId,
      leadId: outreach.leadId,
      type: "NOTE",
      message: `Email to ${recipient} bounced permanently${input.status ? ` (${input.status})` : ""}. The address is now on the do-not-contact list and follow-ups are stopped.`,
    });
    await audit({
      actor: "SYSTEM",
      action: "inbox.bounce_suppress",
      entityType: "Outreach",
      entityId: outreach.id,
      detail: { recipient, status: input.status, reason: input.reason },
    });
    return { action: "suppressed" };
  }

  await logActivity({
    companyId: outreach.companyId,
    leadId: outreach.leadId,
    type: "NOTE",
    message:
      input.permanent === false
        ? `Delivery to ${label} was reported as temporarily failing${input.status ? ` (${input.status})` : ""}. Nothing has been changed.`
        : `A delivery failure was reported for ${label} but it doesn't say whether it is permanent, so nothing has been changed. Check it in the inbox.`,
  });
  return { action: "recorded" };
}
