import { db } from "@/server/db";
import { audit } from "@/server/services/audit";
import { activeVersion, decryptSecret, encryptSecret, payloadVersion, VaultError } from "./crypto";

/**
 * Every place a credential is stored encrypted. Adding a column here is all it takes to bring it under
 * rotation; the guard test fails if a new `*Enc` column appears in the schema and isn't listed.
 */
export const ENCRYPTED_COLUMNS = [
  { model: "emailAccount", field: "smtpPasswordEnc" },
  { model: "emailAccount", field: "imapPasswordEnc" },
] as const;

export interface RotationReport {
  targetVersion: number;
  /** Credentials per key version before the run (so you can see what is still on an old key). */
  before: Record<string, number>;
  rotated: number;
  alreadyCurrent: number;
  /** Credentials that could not be rotated, with why. They are left exactly as they were. */
  failed: { model: string; id: string; field: string; reason: string }[];
}

type Row = { id: string; value: string | null };

async function readColumn(model: string, field: string): Promise<Row[]> {
  // The model/field pair comes only from ENCRYPTED_COLUMNS above, never from user input.
  const delegate = (db as unknown as Record<string, { findMany: (a: unknown) => Promise<Record<string, string | null>[]> }>)[model];
  const rows = await delegate.findMany({ select: { id: true, [field]: true } });
  return rows.map((r) => ({ id: r.id as string, value: r[field] }));
}

export async function credentialVersionCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const col of ENCRYPTED_COLUMNS) {
    for (const row of await readColumn(col.model, col.field)) {
      if (row.value) counts[String(payloadVersion(row.value))] = (counts[String(payloadVersion(row.value))] ?? 0) + 1;
    }
  }
  return counts;
}

/**
 * Re-encrypts every stored credential under the active key version. Each value is decrypted with its own
 * version's key, re-encrypted, and the NEW ciphertext is decrypted again and compared to the original before
 * anything is written. A credential that fails any step is skipped and reported, never half-written, so a run
 * can be repeated safely and a missing old key can't destroy data.
 */
export async function rotateCredentials(opts: { userId?: string; env?: NodeJS.ProcessEnv } = {}): Promise<RotationReport> {
  const env = opts.env ?? process.env;
  const target = activeVersion(env);
  const report: RotationReport = { targetVersion: target, before: await credentialVersionCounts(), rotated: 0, alreadyCurrent: 0, failed: [] };

  for (const col of ENCRYPTED_COLUMNS) {
    for (const row of await readColumn(col.model, col.field)) {
      if (!row.value) continue;
      if (payloadVersion(row.value) === target) {
        report.alreadyCurrent++;
        continue;
      }
      try {
        const plain = decryptSecret(row.value, env);
        const next = encryptSecret(plain, env);
        if (decryptSecret(next, env) !== plain) throw new VaultError("The re-encrypted value did not decrypt back to the original.");
        const delegate = (db as unknown as Record<string, { update: (a: unknown) => Promise<unknown> }>)[col.model];
        await delegate.update({ where: { id: row.id }, data: { [col.field]: next } });
        report.rotated++;
      } catch (err) {
        report.failed.push({ model: col.model, id: row.id, field: col.field, reason: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  await audit({
    actor: opts.userId ? "USER" : "SYSTEM",
    userId: opts.userId,
    action: "vault.rotate",
    entityType: "Vault",
    entityId: `v${target}`,
    detail: { targetVersion: target, rotated: report.rotated, alreadyCurrent: report.alreadyCurrent, failed: report.failed.length },
  });
  return report;
}
