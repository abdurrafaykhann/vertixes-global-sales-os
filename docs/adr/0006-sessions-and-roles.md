# 6. Sessions validated against the database, roles enforced twice

**Status:** accepted

## Context
Signed (JWT) sessions are fast and need no session table, but a token stays valid until it expires. A deleted, deactivated or demoted user would keep their access, and roles checked only in some handlers would leave gaps whenever a route is added.

## Decision
- The token carries a role claim and a `sessionVersion`, but neither is trusted for decisions that matter: the `session` callback re-reads the user on every session read, ends the session if the user is gone, deactivated or on a different version, and takes the role from the database.
- Anything that changes access (role, deactivation, password reset) bumps `sessionVersion`, so open sessions end at once.
- A request proxy applies a blanket role policy (read-only viewers, admin-only areas) in front of every API route and the admin pages, using only the token. The authoritative check is the session read, so a stale token that passes the proxy still gets no session in the handler.
- The policy is one pure function with a role-by-method-by-path matrix test, plus a test that fails if an API route neither authenticates nor is on the explicit public-by-design list.
- Server-side `auth()` returns `null`, not a session object, for a revoked session. (Auth.js merges the token's user beneath whatever a session callback returns, so a callback that merely omits `user` leaves the session signed in; a regression test guards this.)

## Consequences
- One indexed primary-key lookup per session read. Accepted.
- A role change takes effect immediately, not at token expiry.
- Sessions issued before roles existed are asked to sign in once.
- The proxy deliberately skips `/api/auth`: wrapping the sign-in endpoints breaks their CSRF cookies.
