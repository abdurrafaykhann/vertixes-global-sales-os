import { describe, expect, it } from "vitest";
import { activeVersion, decryptSecret, encryptSecret, payloadVersion, VaultError } from "../crypto";
import { DOWN_AFTER, INITIAL_HEALTH, nextHealth, outcomeFromRuns, safeError, type HealthState } from "./health-state";

const ENV1 = { AUTH_SECRET: "a-long-auth-secret-for-tests-only-0123456789" } as unknown as NodeJS.ProcessEnv;
const ENV2 = { ...ENV1, VAULT_KEY_2: "k2-".padEnd(40, "x"), VAULT_ACTIVE_VERSION: "2" } as unknown as NodeJS.ProcessEnv;
const ENV3 = { ...ENV2, VAULT_KEY_3: "k3-".padEnd(40, "y"), VAULT_ACTIVE_VERSION: "3" } as unknown as NodeJS.ProcessEnv;

describe("vault versions", () => {
  it("defaults to version 1 and keeps the exact legacy format (no prefix), so nothing changes until opted in", () => {
    expect(activeVersion(ENV1)).toBe(1);
    const c = encryptSecret("hunter2", ENV1);
    expect(c.startsWith("v")).toBe(false);
    expect(c.split(".")).toHaveLength(3);
    expect(payloadVersion(c)).toBe(1);
    expect(decryptSecret(c, ENV1)).toBe("hunter2");
  });
  it("new writes use the active version and carry a prefix", () => {
    const c = encryptSecret("hunter2", ENV2);
    expect(c.startsWith("v2:")).toBe(true);
    expect(payloadVersion(c)).toBe(2);
    expect(decryptSecret(c, ENV2)).toBe("hunter2");
  });
  it("old data stays readable after the active version moves on (rotation needs this)", () => {
    const v1 = encryptSecret("a", ENV1);
    const v2 = encryptSecret("b", ENV2);
    expect(decryptSecret(v1, ENV3)).toBe("a");
    expect(decryptSecret(v2, ENV3)).toBe("b");
    expect(payloadVersion(encryptSecret("c", ENV3))).toBe(3);
  });
  it("every encryption is different (random IV) but decrypts the same", () => {
    expect(encryptSecret("same", ENV2)).not.toBe(encryptSecret("same", ENV2));
  });
  it("fails loudly: missing key, short key, wrong key, tampered data, malformed input", () => {
    const v2 = encryptSecret("secret", ENV2);
    expect(() => decryptSecret(v2, ENV1)).toThrow(/VAULT_KEY_2 is not set/);
    expect(() => encryptSecret("x", { ...ENV1, VAULT_KEY_2: "short", VAULT_ACTIVE_VERSION: "2" } as unknown as NodeJS.ProcessEnv)).toThrow(/at least 32/);
    expect(() => decryptSecret(v2, { ...ENV2, VAULT_KEY_2: "z".repeat(40) } as unknown as NodeJS.ProcessEnv)).toThrow(VaultError);
    const [iv, tag, data] = v2.replace(/^v2:/, "").split(".");
    const flipped = Buffer.from(data, "base64");
    flipped[0] ^= 1;
    expect(() => decryptSecret(`v2:${iv}.${tag}.${flipped.toString("base64")}`, ENV2)).toThrow(VaultError);
    expect(() => decryptSecret("garbage", ENV2)).toThrow(/Malformed/);
    expect(() => activeVersion({ VAULT_ACTIVE_VERSION: "0" } as unknown as NodeJS.ProcessEnv)).toThrow(/whole number/);
    expect(() => encryptSecret("x", {} as NodeJS.ProcessEnv)).toThrow(/AUTH_SECRET/);
  });
  it("a ciphertext does not contain the plaintext", () => {
    expect(encryptSecret("SuperSecretPassword123", ENV2)).not.toContain("SuperSecret");
  });
});

describe("health state machine", () => {
  const t = (n: number) => new Date(`2026-03-01T00:0${n}:00Z`);
  const ok = { kind: "ok", latencyMs: 40 } as const;
  const fail = (e = "boom") => ({ kind: "fail", error: e }) as const;

  it("walks UNKNOWN/HEALTHY -> DEGRADED -> DOWN on consecutive failures", () => {
    let s: HealthState = nextHealth(INITIAL_HEALTH, ok, t(0));
    expect(s.status).toBe("HEALTHY");
    s = nextHealth(s, fail(), t(1));
    expect(s.status).toBe("DEGRADED");
    s = nextHealth(s, fail(), t(2));
    expect(s.status).toBe("DEGRADED");
    s = nextHealth(s, fail(), t(3));
    expect(s.status).toBe("DOWN");
    expect(s.consecutiveFailures).toBe(DOWN_AFTER);
  });
  it("one success always recovers to HEALTHY and clears the error but keeps the failure time", () => {
    let s = nextHealth(INITIAL_HEALTH, ok, t(0));
    for (let i = 1; i <= 4; i++) s = nextHealth(s, fail(), t(i));
    expect(s.status).toBe("DOWN");
    s = nextHealth(s, ok, t(5));
    expect(s).toMatchObject({ status: "HEALTHY", consecutiveFailures: 0, lastError: null });
    expect(s.lastFailureAt).toEqual(t(4));
    expect(s.lastSuccessAt).toEqual(t(5));
  });
  it("a failure keeps the last good time visible", () => {
    const s = nextHealth(nextHealth(INITIAL_HEALTH, ok, t(0)), fail("down"), t(1));
    expect(s.lastSuccessAt).toEqual(t(0));
    expect(s.lastError).toBe("down");
  });
  it("unconfigured is not a failure and resets the counters, but remembers history", () => {
    let s = nextHealth(nextHealth(INITIAL_HEALTH, ok, t(0)), fail(), t(1));
    s = nextHealth(s, { kind: "unconfigured" }, t(2));
    expect(s).toMatchObject({ status: "UNCONFIGURED", consecutiveFailures: 0, lastError: null });
    expect(s.lastSuccessAt).toEqual(t(0));
  });
  it("a first-ever failure from UNCONFIGURED is DEGRADED, not DOWN", () => {
    expect(nextHealth(INITIAL_HEALTH, fail(), t(0)).status).toBe("DEGRADED");
  });
  it("no data leaves a healthy/degraded state alone and moves UNCONFIGURED to UNKNOWN", () => {
    expect(nextHealth(INITIAL_HEALTH, { kind: "nodata" }, t(0)).status).toBe("UNKNOWN");
    const healthy = nextHealth(INITIAL_HEALTH, ok, t(0));
    expect(nextHealth(healthy, { kind: "nodata" }, t(1)).status).toBe("HEALTHY");
  });
  it("counts one recorded call once: re-checking the same failed call never escalates to DOWN", () => {
    const call = new Date("2026-02-28T12:00:00Z");
    const failed = { kind: "fail", error: "429", at: call } as const;
    let s = nextHealth(INITIAL_HEALTH, failed, t(1));
    for (let i = 2; i <= 6; i++) s = nextHealth(s, failed, t(i));
    expect(s).toMatchObject({ status: "DEGRADED", consecutiveFailures: 1 });
    expect(s.lastFailureAt).toEqual(call); // the time of the call, not of the check
    expect(s.lastCheckedAt).toEqual(t(6));
    // a genuinely newer failed call does count
    s = nextHealth(s, { kind: "fail", error: "429", at: new Date("2026-02-28T13:00:00Z") }, t(7));
    expect(s.consecutiveFailures).toBe(2);
  });
  it("uses the call's own time for last worked", () => {
    const call = new Date("2026-02-27T08:00:00Z");
    expect(nextHealth(INITIAL_HEALTH, { kind: "ok", latencyMs: 9, at: call }, t(1)).lastSuccessAt).toEqual(call);
  });
  it("derives an AI provider outcome from its newest call, without probing", () => {
    expect(outcomeFromRuns([])).toEqual({ kind: "nodata" });
    expect(outcomeFromRuns([{ status: "SUCCESS", latencyMs: 120 }, { status: "FAILED", error: "old" }])).toEqual({ kind: "ok", latencyMs: 120 });
    expect(outcomeFromRuns([{ status: "FAILED", error: "429 rate limit" }, { status: "SUCCESS" }])).toEqual({ kind: "fail", error: "429 rate limit" });
  });
});

describe("safeError never leaks a secret", () => {
  it("removes known secrets, bearer tokens and key=value pairs, and trims length", () => {
    expect(safeError("auth failed for hunter2-password", ["hunter2-password"])).not.toContain("hunter2");
    expect(safeError("Authorization: Bearer abc.def.ghi failed")).not.toContain("abc.def.ghi");
    expect(safeError('request failed api_key=sk-12345 more')).not.toContain("sk-12345");
    expect(safeError('{"password":"letmein"}')).not.toContain("letmein");
    expect(safeError("x".repeat(1000)).length).toBeLessThanOrEqual(300);
  });
  it("ignores very short 'secrets' so ordinary words are not mangled", () => {
    expect(safeError("connection refused", ["a", "ab"])).toBe("connection refused");
  });
});
