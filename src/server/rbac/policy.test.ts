import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_ONLY_PREFIXES, canManageUsers, decide, ROLES, SAFE_METHODS } from "./policy";

const MUTATING = ["POST", "PUT", "PATCH", "DELETE"];

describe("role policy matrix", () => {
  it("VIEWER can read but can never mutate anything under /api (except signing in/out)", () => {
    for (const m of MUTATING) {
      expect(decide("VIEWER", m, "/api/leads").allowed).toBe(false);
      expect(decide("VIEWER", m, "/api/outreach/campaigns/abc/approve").allowed).toBe(false);
      expect(decide("VIEWER", m, "/api/anything/at/all").allowed).toBe(false);
    }
    for (const m of ["GET", "HEAD"]) expect(decide("VIEWER", m, "/api/leads").allowed).toBe(true);
    expect(decide("VIEWER", "POST", "/api/auth/signout").allowed).toBe(true);
  });

  it("MEMBER does everyday work but not admin-only areas", () => {
    for (const m of MUTATING) {
      expect(decide("MEMBER", m, "/api/leads").allowed).toBe(true);
      for (const p of ADMIN_ONLY_PREFIXES) {
        expect(decide("MEMBER", m, p).allowed, `${m} ${p}`).toBe(false);
        expect(decide("MEMBER", m, `${p}/x/y`).allowed, `${m} ${p}/x/y`).toBe(false);
      }
    }
  });

  it("ADMIN can do everything", () => {
    for (const m of [...MUTATING, ...SAFE_METHODS]) for (const p of ["/api/leads", ...ADMIN_ONLY_PREFIXES, "/admin/audit"]) expect(decide("ADMIN", m, p).allowed).toBe(true);
  });

  it("the admin area is closed to non-admins even for reading, but the owner picker stays open", () => {
    expect(decide("MEMBER", "GET", "/api/admin/users").allowed).toBe(false);
    expect(decide("VIEWER", "GET", "/api/admin/audit").allowed).toBe(false);
    expect(decide("ADMIN", "GET", "/api/admin/users").allowed).toBe(true);
    expect(decide("MEMBER", "GET", "/api/users").allowed).toBe(true);
    expect(decide("VIEWER", "GET", "/api/users").allowed).toBe(true);
    expect(decide("MEMBER", "POST", "/api/users").allowed).toBe(true); // no such mutation exists; not an admin surface
  });

  it("a missing, empty or unknown role gets nothing, never admin by default", () => {
    for (const role of [undefined, null, "", "admin", "SUPERUSER", "OWNER"]) {
      expect(decide(role, "GET", "/api/leads").allowed).toBe(false);
      expect(decide(role, "POST", "/api/leads").allowed).toBe(false);
    }
  });

  it("path matching is by whole segment, case-insensitive, and trailing-slash safe", () => {
    expect(decide("MEMBER", "POST", "/api/adminx").allowed).toBe(true); // not /api/admin
    expect(decide("MEMBER", "POST", "/api/admin/").allowed).toBe(false);
    expect(decide("MEMBER", "POST", "/API/Admin").allowed).toBe(false);
    expect(decide("MEMBER", "DELETE", "/api/settings/ai").allowed).toBe(false);
    expect(decide("MEMBER", "POST", "/api/integrations/vault/rotate").allowed).toBe(false);
    expect(decide("MEMBER", "POST", "/api/integrations/health").allowed).toBe(true); // checking health is safe for members
  });

  it("method names are case-insensitive", () => {
    expect(decide("VIEWER", "post", "/api/leads").allowed).toBe(false);
    expect(decide("VIEWER", "get", "/api/leads").allowed).toBe(true);
  });

  it("admin-only pages are closed to non-admins", () => {
    expect(decide("MEMBER", "GET", "/admin/users").allowed).toBe(false);
    expect(decide("VIEWER", "GET", "/admin").allowed).toBe(false);
    expect(decide("MEMBER", "GET", "/leads").allowed).toBe(true);
  });

  it("denials always explain themselves", () => {
    expect(decide("VIEWER", "POST", "/api/leads").reason).toMatch(/read-only/);
    expect(decide("MEMBER", "POST", "/api/admin/users").reason).toMatch(/administrator/);
  });

  it("only ADMIN manages users", () => {
    expect(ROLES.filter((r) => canManageUsers(r))).toEqual(["ADMIN"]);
    expect(canManageUsers(undefined)).toBe(false);
  });
});

// Every API route is accounted for: it must authenticate (via auth() or handle()) or be on this short, explicit
// list of routes that are public by design and protect themselves another way (signature, signed token, etc.).
const PUBLIC_BY_DESIGN: Record<string, string> = {
  "auth/[...nextauth]/route.ts": "the sign-in endpoint itself",
  "integrations/cal/webhook/route.ts": "Cal.com webhook, verified by HMAC signature",
  "job-status/route.ts": "reports job state; guarded by its own check",
  "lead-ingestion/route.ts": "machine ingestion, guarded by its own check",
  "unsubscribe/route.ts": "recipient-facing, signed token",
  "workflows/[id]/callback/route.ts": "n8n callback, verified by HMAC signature",
};

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? routeFiles(p) : n === "route.ts" ? [p] : [];
  });
}

describe("every API route is protected or explicitly public", () => {
  const root = join(process.cwd(), "src", "app", "api");
  const files = routeFiles(root).map((f) => ({ rel: relative(root, f).split(sep).join("/"), src: readFileSync(f, "utf8") }));

  it("finds the routes", () => expect(files.length).toBeGreaterThan(50));

  it("each route authenticates, or is on the public-by-design list", () => {
    const unprotected = files.filter((f) => !/await auth\(\)|handle\(/.test(f.src) && !(f.rel in PUBLIC_BY_DESIGN)).map((f) => f.rel);
    expect(unprotected).toEqual([]);
  });

  it("the public-by-design list has no stale entries", () => {
    const present = new Set(files.map((f) => f.rel));
    expect(Object.keys(PUBLIC_BY_DESIGN).filter((k) => !present.has(k))).toEqual([]);
  });
});

// Regression guard for a real bug found while building this: Auth.js merges the token's own user underneath
// whatever the session callback returns, so a callback that merely OMITS `user` leaves a revoked session signed
// in for every server-side auth() call. Both locks below must stay in place.
describe("revoked sessions fail closed", () => {
  it("the session callback blanks `user` explicitly, and auth() returns null for a session without a user", () => {
    const cfg = readFileSync(join(process.cwd(), "src", "server", "auth", "config.ts"), "utf8");
    const idx = readFileSync(join(process.cwd(), "src", "server", "auth", "index.ts"), "utf8");
    expect(cfg).toMatch(/user: undefined, expires/);
    expect(idx).toMatch(/session\?\.user\?\.id \? session : null/);
  });
  it("the request proxy leaves /api/auth alone (wrapping the sign-in endpoints breaks CSRF cookies)", () => {
    const proxy = readFileSync(join(process.cwd(), "src", "proxy.ts"), "utf8");
    expect(proxy).toMatch(/\(\?!auth/);
  });
});

describe("do-not-contact list", () => {
  it("anyone who can work can ADD an entry, but only an administrator can REMOVE one", () => {
    expect(decide("MEMBER", "POST", "/api/suppression").allowed).toBe(true);
    expect(decide("MEMBER", "DELETE", "/api/suppression/abc").allowed).toBe(false);
    expect(decide("MEMBER", "DELETE", "/api/suppression/abc").reason).toMatch(/administrator/);
    expect(decide("ADMIN", "DELETE", "/api/suppression/abc").allowed).toBe(true);
    expect(decide("VIEWER", "POST", "/api/suppression").allowed).toBe(false);
    expect(decide("VIEWER", "GET", "/api/suppression").allowed).toBe(true);
  });
});
