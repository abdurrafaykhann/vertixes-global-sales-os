import crypto from "crypto";

/**
 * Encrypts email-account credentials (SMTP/IMAP passwords) at rest —
 * the DB never stores a plain password. The AES key is derived from
 * AUTH_SECRET (already a required, already-secret env var) rather than
 * requiring a brand-new secret to set up — free-first, no extra
 * external service. Changing AUTH_SECRET later would make previously
 * stored credentials undecryptable; that trade-off is documented in
 * the Settings UI, not hidden.
 */
function getKey(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET must be set to store encrypted email credentials.");
  return crypto.createHash("sha256").update(`${secret}:email-account-credentials`).digest();
}

export function encryptSecret(plainText: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv, authTag, encrypted].map((b) => b.toString("base64")).join(".");
}

export function decryptSecret(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(".");
  if (!ivB64 || !tagB64 || !dataB64) throw new Error("Malformed encrypted credential.");
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
