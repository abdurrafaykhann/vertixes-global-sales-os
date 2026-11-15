/**
 * Explicit opt-in switches that can only ever relax a safety rule. Every switch fails
 * closed: only the exact string "true" enables it, so an unset, empty or mistyped value
 * leaves the protection on.
 */

/**
 * Follow-ups are AI-written. Without this switch they can never be sent unreviewed
 * (audit F-01); SendGate enforces it independently of any caller.
 */
export function isFollowUpAutoSendEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.FOLLOWUP_AUTOSEND_ENABLED === "true";
}
