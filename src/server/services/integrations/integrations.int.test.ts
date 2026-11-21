import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeEach, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import { startSmtpSink } from "@/test/smtp-sink";
import { decryptSecret, encryptSecret, payloadVersion } from "@/server/services/crypto";
import { ENCRYPTED_COLUMNS, credentialVersionCounts, rotateCredentials } from "@/server/services/vault-rotation";
import { buildTargets, listHealth, runHealthChecks, type HealthTarget } from "./health";

const BASE_ENV = { ...process.env };
const setEnv = (e: Record<string, string | undefined>) => {
  for (const [k, v] of Object.entries(e)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
};
const restoreEnv = () => {
  for (const k of ["VAULT_KEY_2", "VAULT_KEY_3", "VAULT_ACTIVE_VERSION", "N8N_BASE_URL"]) {
    if (BASE_ENV[k] === undefined) delete process.env[k];
    else process.env[k] = BASE_ENV[k];
  }
};

const target = (key: string, probe: HealthTarget["probe"], secrets: string[] = []): HealthTarget => ({ key, kind: "database", label: key, secrets, probe });
const at = (n: number) => () => new Date(`2026-03-01T00:0${n}:00Z`);

describeDb("integration health and vault against real Postgres", () => {
  beforeEach(async () => {
    await resetDb();
    process.env.AUTH_SECRET = process.env.AUTH_SECRET ?? "test-secret-test-secret-test-secret";
  });
  afterEach(restoreEnv);
  afterAll(async () => {
    await db.$disconnect();
  });

  // ──────────────────────────────── health ────────────────────────────────

  it("persists state across runs: degraded, then down on the third failure, then healthy again", async () => {
    let ok = false;
    const t = target("svc", async () => (ok ? { kind: "ok", latencyMs: 5 } : { kind: "fail", error: "refused" }));
    await runHealthChecks({ targets: [t], now: at(1) });
    expect((await listHealth())[0].status).toBe("DEGRADED");
    await runHealthChecks({ targets: [t], now: at(2) });
    expect((await listHealth())[0].status).toBe("DEGRADED");
    await runHealthChecks({ targets: [t], now: at(3) });
    expect((await listHealth())[0]).toMatchObject({ status: "DOWN", consecutiveFailures: 3, lastError: "refused" });
    ok = true;
    await runHealthChecks({ targets: [t], now: at(4) });
    expect((await listHealth())[0]).toMatchObject({ status: "HEALTHY", consecutiveFailures: 0, lastError: null, latencyMs: 5 });
    expect((await listHealth())[0].lastFailureAt).toEqual(at(3)());
  });

  it("a probe that throws is recorded as a failure, with secrets removed from the stored message", async () => {
    const t = target("leaky", async () => {
      throw new Error("login failed for hunter2-secret-password with Bearer abc123def456");
    }, ["hunter2-secret-password"]);
    await runHealthChecks({ targets: [t], now: at(1) });
    const row = (await listHealth())[0];
    expect(row.status).toBe("DEGRADED");
    expect(row.lastError).not.toContain("hunter2-secret-password");
    expect(row.lastError).not.toContain("abc123def456");
  });

  it("one failing probe never stops the others", async () => {
    const rows = await runHealthChecks({
      targets: [target("a", async () => { throw new Error("x"); }), target("b", async () => ({ kind: "ok", latencyMs: 1 }))],
      now: at(1),
    });
    expect(rows.map((r) => [r.key, r.status])).toEqual([["a", "DEGRADED"], ["b", "HEALTHY"]]);
  });

  it("the default targets cover the database, and n8n is 'not set up' without N8N_BASE_URL", async () => {
    setEnv({ N8N_BASE_URL: undefined });
    const rows = await runHealthChecks();
    expect(rows.find((r) => r.key === "database")?.status).toBe("HEALTHY");
    expect(rows.find((r) => r.key === "n8n")?.status).toBe("UNCONFIGURED");
  });

  it("AI providers are judged from their real calls without any probe, and unseen providers don't appear", async () => {
    await db.aiRun.createMany({
      data: [
        { task: "T", provider: "groq", status: "SUCCESS", latencyMs: 90, createdAt: new Date(Date.now() - 2000) },
        { task: "T", provider: "cerebras", status: "SUCCESS", latencyMs: 90, createdAt: new Date(Date.now() - 3000) },
        { task: "T", provider: "cerebras", status: "FAILED", error: "429 rate limit", latencyMs: 90, createdAt: new Date(Date.now() - 1000) },
        { task: "T", provider: "old", status: "SUCCESS", latencyMs: 1, createdAt: new Date(Date.now() - 30 * 86_400_000) },
      ],
    });
    const rows = await runHealthChecks({ targets: (await buildTargets()).filter((t) => t.kind === "ai") });
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by["ai:groq"].status).toBe("HEALTHY");
    expect(by["ai:cerebras"]).toMatchObject({ status: "DEGRADED", lastError: "429 rate limit" });
    expect(by["ai:old"]).toBeUndefined();
  });

  it("really logs in to an SMTP server, and reports a closed port as a failure without leaking the password", async () => {
    const sink = await startSmtpSink();
    try {
      const good = await db.emailAccount.create({ data: { label: "Sink", smtpHost: "127.0.0.1", smtpPort: sink.port, smtpUser: "u", smtpPasswordEnc: encryptSecret("pw-sink-123456") } });
      const bad = await db.emailAccount.create({ data: { label: "Closed", smtpHost: "127.0.0.1", smtpPort: 1, smtpUser: "u", smtpPasswordEnc: encryptSecret("pw-closed-123456") } });
      const rows = await runHealthChecks({ targets: (await buildTargets()).filter((t) => t.kind === "smtp") });
      const by = Object.fromEntries(rows.map((r) => [r.key, r]));
      expect(by[`smtp:${good.id}`].status).toBe("HEALTHY");
      expect(by[`smtp:${bad.id}`].status).toBe("DEGRADED");
      expect(by[`smtp:${bad.id}`].lastError).not.toContain("pw-closed-123456");
      expect(sink.mails).toHaveLength(0); // a health check never sends mail
    } finally {
      await sink.close();
    }
  });

  it("a stored password that can't be decrypted is reported, not crashed on", async () => {
    await db.emailAccount.create({ data: { label: "Broken", smtpHost: "127.0.0.1", smtpPort: 1, smtpUser: "u", smtpPasswordEnc: "v9:AAAA.BBBB.CCCC" } });
    const rows = await runHealthChecks({ targets: (await buildTargets()).filter((t) => t.kind === "smtp") });
    expect(rows[0].status).toBe("DEGRADED");
    expect(rows[0].lastError).toMatch(/could not be decrypted/);
  });

  // ──────────────────────────────── vault rotation ────────────────────────────────

  it("every encrypted column in the schema is covered by rotation (guard against a forgotten column)", () => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const found: string[] = [];
    for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
      for (const f of m[2].matchAll(/^\s+(\w+Enc)\s+String/gm)) found.push(`${m[1][0].toLowerCase()}${m[1].slice(1)}.${f[1]}`);
    }
    expect(found.sort()).toEqual(ENCRYPTED_COLUMNS.map((c) => `${c.model}.${c.field}`).sort());
  });

  it("rotates everything to the new key, keeps every password readable, and is safe to repeat", async () => {
    const a = await db.emailAccount.create({ data: { label: "A", smtpHost: "h", smtpUser: "u", smtpPasswordEnc: encryptSecret("smtp-pass-A"), imapPasswordEnc: encryptSecret("imap-pass-A") } });
    const b = await db.emailAccount.create({ data: { label: "B", smtpHost: "h", smtpUser: "u", smtpPasswordEnc: encryptSecret("smtp-pass-B") } });
    expect(await credentialVersionCounts()).toEqual({ "1": 3 });

    setEnv({ VAULT_KEY_2: "k2-".padEnd(40, "x"), VAULT_ACTIVE_VERSION: "2" });
    const first = await rotateCredentials();
    expect(first).toMatchObject({ targetVersion: 2, rotated: 3, alreadyCurrent: 0, failed: [] });
    expect(await credentialVersionCounts()).toEqual({ "2": 3 });

    const ra = await db.emailAccount.findUniqueOrThrow({ where: { id: a.id } });
    const rb = await db.emailAccount.findUniqueOrThrow({ where: { id: b.id } });
    expect(payloadVersion(ra.smtpPasswordEnc)).toBe(2);
    expect(decryptSecret(ra.smtpPasswordEnc)).toBe("smtp-pass-A");
    expect(decryptSecret(ra.imapPasswordEnc!)).toBe("imap-pass-A");
    expect(decryptSecret(rb.smtpPasswordEnc)).toBe("smtp-pass-B");
    expect(rb.imapPasswordEnc).toBeNull();

    const second = await rotateCredentials();
    expect(second).toMatchObject({ rotated: 0, alreadyCurrent: 3 });
  });

  it("a credential whose old key is gone is reported and left untouched; the others still rotate", async () => {
    const ok = await db.emailAccount.create({ data: { label: "OK", smtpHost: "h", smtpUser: "u", smtpPasswordEnc: encryptSecret("fine-password") } });
    const orphan = await db.emailAccount.create({ data: { label: "Orphan", smtpHost: "h", smtpUser: "u", smtpPasswordEnc: "v7:AAAA.BBBB.CCCC" } });
    setEnv({ VAULT_KEY_2: "k2-".padEnd(40, "x"), VAULT_ACTIVE_VERSION: "2" });
    const rep = await rotateCredentials();
    expect(rep.rotated).toBe(1);
    expect(rep.failed).toHaveLength(1);
    expect(rep.failed[0]).toMatchObject({ id: orphan.id, field: "smtpPasswordEnc" });
    expect((await db.emailAccount.findUniqueOrThrow({ where: { id: orphan.id } })).smtpPasswordEnc).toBe("v7:AAAA.BBBB.CCCC");
    expect(decryptSecret((await db.emailAccount.findUniqueOrThrow({ where: { id: ok.id } })).smtpPasswordEnc)).toBe("fine-password");
  });

  it("rotation is audited without recording any secret", async () => {
    await db.emailAccount.create({ data: { label: "A", smtpHost: "h", smtpUser: "u", smtpPasswordEnc: encryptSecret("audit-me-please") } });
    setEnv({ VAULT_KEY_2: "k2-".padEnd(40, "x"), VAULT_ACTIVE_VERSION: "2" });
    await rotateCredentials();
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "vault.rotate" } });
    expect(JSON.stringify(log)).not.toContain("audit-me-please");
    expect(log.after).toMatchObject({ actor: "SYSTEM", rotated: 1 });
  });
});
