import { randomBytes } from "crypto";

/** Cryptographically secure, unguessable public report token. */
export function generateReportToken(): string {
  return randomBytes(24).toString("base64url");
}
