import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { decide, isRole } from "@/server/rbac/policy";

/**
 * A blanket role check in front of every API route and the admin pages, so a new route can't forget it.
 * It reads only the signed session token (no database): the role claim is a fast first filter. The
 * authoritative check is the `session` callback in the auth config, which re-reads the user from the database
 * on every `auth()` call, so a stale or revoked token gets no session in the route handler even if it gets
 * past here. Requests with no session at all pass through untouched: public endpoints (webhooks, unsubscribe)
 * must keep working, and every other route returns 401 for them.
 */
const { auth } = NextAuth({
  providers: [],
  session: { strategy: "jwt" },
  callbacks: {
    session: ({ session, token }) => {
      (session as unknown as { role?: string }).role = typeof token.role === "string" ? token.role : undefined;
      return session;
    },
  },
});

export default auth((req) => {
  const session = req.auth as ({ role?: string; user?: unknown } | null);
  if (!session?.user) return NextResponse.next();
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");

  if (!isRole(session.role)) {
    // A token from before roles existed: ask for a fresh sign-in rather than guessing a role.
    return isApi
      ? NextResponse.json({ error: "Your session is out of date. Please sign in again." }, { status: 401 })
      : NextResponse.redirect(new URL("/login", req.url));
  }
  const decision = decide(session.role, req.method, pathname);
  if (decision.allowed) return NextResponse.next();
  return isApi ? NextResponse.json({ error: decision.reason }, { status: 403 }) : NextResponse.redirect(new URL("/overview", req.url));
});

// /api/auth is left out on purpose: the sign-in endpoints manage their own cookies and must not be wrapped.
export const config = { matcher: ["/api/((?!auth(?:/|$)).*)", "/admin/:path*"] };
