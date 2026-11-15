import { describe, expect, it } from "vitest";
import { LOGIN_MAX_FAILURES, isLockedOut, normalizeLoginEmail } from "./login-throttle";

describe("login throttle decision", () => {
  it("allows attempts below the limit", () => {
    expect(isLockedOut(0)).toBe(false);
    expect(isLockedOut(LOGIN_MAX_FAILURES - 1)).toBe(false);
  });

  it("locks at and above the limit", () => {
    expect(isLockedOut(LOGIN_MAX_FAILURES)).toBe(true);
    expect(isLockedOut(LOGIN_MAX_FAILURES + 50)).toBe(true);
  });

  it("respects a custom limit", () => {
    expect(isLockedOut(3, 3)).toBe(true);
    expect(isLockedOut(2, 3)).toBe(false);
  });

  it("normalises emails so case/whitespace can't evade the counter", () => {
    expect(normalizeLoginEmail("  Admin@Example.COM ")).toBe("admin@example.com");
  });
});
