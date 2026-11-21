import crypto from "crypto";

/**
 * Encrypts stored credentials (SMTP/IMAP passwords) at rest, with versioned keys so a key can be rotated
 * without ever making stored data undecryptable.
 *
 * Payload formats (both AES-256-GCM, base64 parts joined by ".", so a wrong key or edited data fails loudly):
 *   legacy / version 1:  iv.tag.data                (key derived from AUTH_SECRET, exactly as before)
 *   version N >= 2:      vN:iv.tag.data             (key derived from the env var VAULT_KEY_N)
 *
 * New writes use VAULT_ACTIVE_VERSION (default 1, so nothing changes until you opt in). To rotate:
 *   1. set VAULT_KEY_2 to a new random string of 32+ characters (keep the old keys set),
 *   2. set VAULT_ACTIVE_VERSION=2 and redeploy,
 *   3. run the rotation from Settings (or `npm run vault:rotate`), which re-encrypts every stored credential,
 *   4. once it reports nothing left on an older version, the old key can be retired.
 * Nothing is deleted or overwritten before the new ciphertext has been decrypted back to the original value.
 */
const LEGACY_VERSION = 1;
const MIN_KEY_LENGTH = 32;

export class VaultError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultError";
  }
}

export function activeVersion(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.VAULT_ACTIVE_VERSION;
  if (!raw) return LEGACY_VERSION;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new VaultError("VAULT_ACTIVE_VERSION must be a whole number of 1 or more.");
  return n;
}

function keyFor(version: number, env: NodeJS.ProcessEnv): Buffer {
  if (version === LEGACY_VERSION) {
    const secret = env.AUTH_SECRET;
    if (!secret) throw new VaultError("AUTH_SECRET must be set to store encrypted email credentials.");
    return crypto.createHash("sha256").update(`${secret}:email-account-credentials`).digest();
  }
  const secret = env[`VAULT_KEY_${version}`];
  if (!secret) throw new VaultError(`This credential was encrypted with key version ${version}, but VAULT_KEY_${version} is not set.`);
  if (secret.length < MIN_KEY_LENGTH) throw new VaultError(`VAULT_KEY_${version} must be at least ${MIN_KEY_LENGTH} characters.`);
  return crypto.createHash("sha256").update(`${secret}:vault:v${version}`).digest();
}

/** Which key version produced this ciphertext. */
export function payloadVersion(payload: string): number {
  const m = /^v(\d+):/.exec(payload);
  return m ? Number(m[1]) : LEGACY_VERSION;
}

export function encryptSecret(plainText: string, env: NodeJS.ProcessEnv = process.env): string {
  const version = activeVersion(env);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyFor(version, env), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const body = [iv, cipher.getAuthTag(), encrypted].map((b) => b.toString("base64")).join(".");
  return version === LEGACY_VERSION ? body : `v${version}:${body}`;
}

export function decryptSecret(payload: string, env: NodeJS.ProcessEnv = process.env): string {
  const version = payloadVersion(payload);
  const body = payload.replace(/^v\d+:/, "");
  const [ivB64, tagB64, dataB64] = body.split(".");
  if (!ivB64 || !tagB64 || !dataB64) throw new VaultError("Malformed encrypted credential.");
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", keyFor(version, env), Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
  } catch (err) {
    if (err instanceof VaultError) throw err;
    throw new VaultError(`Could not decrypt a credential with key version ${version}: the key is wrong or the data was altered.`);
  }
}
