import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MissingSecretError, hmacHex, safeEqual, verifyHmacToken } from "./secrets";

describe("secrets helpers", () => {
  const original = process.env.AUTH_SECRET;
  beforeEach(() => {
    process.env.AUTH_SECRET = "test-secret-for-unit-tests";
  });
  afterEach(() => {
    if (original === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = original;
  });

  it("produces a stable HMAC and verifies it", () => {
    const token = hmacHex("job-1");
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(hmacHex("job-1")).toBe(token);
    expect(verifyHmacToken("job-1", token)).toBe(true);
  });

  it("rejects a token for a different payload, a tampered token, or no token", () => {
    const token = hmacHex("job-1");
    expect(verifyHmacToken("job-2", token)).toBe(false);
    expect(verifyHmacToken("job-1", token.slice(0, -1) + (token.endsWith("0") ? "1" : "0"))).toBe(false);
    expect(verifyHmacToken("job-1", "")).toBe(false);
    expect(verifyHmacToken("job-1", null)).toBe(false);
    expect(verifyHmacToken("job-1", "short")).toBe(false);
  });

  it("fails closed when AUTH_SECRET is unset: signing throws, verifying returns false", () => {
    delete process.env.AUTH_SECRET;
    expect(() => hmacHex("job-1")).toThrow(MissingSecretError);
    expect(verifyHmacToken("job-1", "a".repeat(64))).toBe(false);
  });

  it("does NOT accept a token signed with the old literal fallback secret", () => {
    // Regression for audit F-13: a publicly known secret must never validate.
    const forged = crypto.createHmac("sha256", "dev-fallback-secret").update("job-1").digest("hex");
    expect(verifyHmacToken("job-1", forged)).toBe(false);
  });

  it("safeEqual handles equal, unequal and different-length strings", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
  });
});
