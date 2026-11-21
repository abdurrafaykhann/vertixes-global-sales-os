import { describe, expect, it } from "vitest";
import { checkSession } from "@/server/auth/session-check";
import { planUserChange, type UserRow } from "./users";

const now = new Date("2026-03-01T00:00:00Z");
const user = (o: Partial<UserRow> & { id: string }): UserRow => ({ role: "MEMBER", disabledAt: null, ...o });

describe("planUserChange", () => {
  const admin = user({ id: "a1", role: "ADMIN" });
  const member = user({ id: "m1" });

  it("promotes and demotes other people, ending their sessions", () => {
    expect(planUserChange("a1", member, { role: "ADMIN" }, 1, now)).toEqual({ data: { role: "ADMIN" }, bumpSession: true });
    expect(planUserChange("a1", member, { role: "VIEWER" }, 1, now)).toEqual({ data: { role: "VIEWER" }, bumpSession: true });
  });
  it("deactivates and reactivates, and only deactivating ends sessions", () => {
    expect(planUserChange("a1", member, { disabled: true }, 1, now)).toEqual({ data: { disabledAt: now }, bumpSession: true });
    expect(planUserChange("a1", user({ id: "m1", disabledAt: now }), { disabled: false }, 1, now)).toEqual({ data: { disabledAt: null }, bumpSession: false });
  });
  it("a password reset ends sessions and changes no role", () => {
    expect(planUserChange("a1", member, { newPassword: "a-long-enough-password" }, 1, now)).toEqual({ data: {}, bumpSession: true });
  });
  it("rejects short passwords and no-op changes", () => {
    expect(planUserChange("a1", member, { newPassword: "short" }, 1, now).error).toMatch(/at least 12/);
    expect(planUserChange("a1", member, {}, 1, now).error).toMatch(/Nothing to change/);
    expect(planUserChange("a1", member, { role: "MEMBER" }, 1, now).error).toMatch(/Nothing to change/);
    expect(planUserChange("a1", member, { disabled: false }, 1, now).error).toMatch(/Nothing to change/);
  });
  it("you can't change your own role or deactivate yourself, even with other admins around", () => {
    expect(planUserChange("a1", admin, { role: "MEMBER" }, 3, now).error).toMatch(/your own role/);
    expect(planUserChange("a1", admin, { disabled: true }, 3, now).error).toMatch(/your own role/);
  });
  it("you can reset your own password", () => {
    expect("error" in planUserChange("a1", admin, { newPassword: "a-long-enough-password" }, 1, now) && planUserChange("a1", admin, { newPassword: "a-long-enough-password" }, 1, now).error).toBeFalsy();
  });
  it("the last active administrator can't be demoted or deactivated by anyone", () => {
    expect(planUserChange("other", admin, { role: "MEMBER" }, 1, now).error).toMatch(/only active administrator/);
    expect(planUserChange("other", admin, { disabled: true }, 1, now).error).toMatch(/only active administrator/);
    expect(planUserChange("other", admin, { role: "MEMBER" }, 2, now).error).toBeUndefined();
  });
  it("an already-deactivated admin doesn't count as the last one", () => {
    const off = user({ id: "a2", role: "ADMIN", disabledAt: now });
    expect(planUserChange("a1", off, { role: "MEMBER" }, 1, now).error).toBeUndefined();
  });
  it("rejects an invalid role", () => {
    expect(planUserChange("a1", member, { role: "OWNER" as never }, 1, now).error).toMatch(/valid role/);
  });
});

describe("checkSession (what makes a session stale)", () => {
  const ok = { role: "MEMBER", disabledAt: null, sessionVersion: 3 };
  const R = "MEMBER"; // the role claim stamped into the token at sign-in
  it("accepts a matching, active user and returns the DATABASE role", () => {
    expect(checkSession(3, ok, R)).toEqual({ ok: true, role: "MEMBER" });
    expect(checkSession(3, { ...ok, role: "VIEWER" }, "ADMIN")).toEqual({ ok: true, role: "VIEWER" }); // the token's claim is never trusted
  });
  it("rejects a user who no longer exists", () => expect(checkSession(3, null, R)).toEqual({ ok: false, reason: "missing" }));
  it("rejects a deactivated user", () => expect(checkSession(3, { ...ok, disabledAt: new Date() }, R)).toEqual({ ok: false, reason: "disabled" }));
  it("rejects a token from before the session version was bumped", () => {
    expect(checkSession(2, ok, R)).toEqual({ ok: false, reason: "stale" });
    expect(checkSession(4, ok, R)).toEqual({ ok: false, reason: "stale" });
  });
  it("treats a token with no version (issued before versioning) as version 0", () => {
    expect(checkSession(undefined, { ...ok, sessionVersion: 0 }, R)).toEqual({ ok: true, role: "MEMBER" });
    expect(checkSession(undefined, ok, R)).toEqual({ ok: false, reason: "stale" });
  });
  it("rejects an unknown role rather than defaulting to any access", () => {
    expect(checkSession(3, { ...ok, role: "ROOT" }, R)).toEqual({ ok: false, reason: "bad-role" });
  });
  // Regression: a browser still signed in from before roles existed got a dashboard whose panels all failed
  // ("Couldn't load the overview"), because pages accepted the old token while the request proxy refused it.
  it("rejects a token issued before roles existed, so the person is sent to sign in again", () => {
    for (const role of [undefined, null, "", 5]) expect(checkSession(0, { ...ok, sessionVersion: 0 }, role)).toEqual({ ok: false, reason: "legacy" });
  });
});
