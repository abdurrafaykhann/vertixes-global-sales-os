import NextAuth from "next-auth";
import { authConfig } from "./config";

const nextAuth = NextAuth(authConfig);

export const { handlers, signIn, signOut } = nextAuth;

/**
 * The current session, or null. A session without a user (a revoked, deactivated or stale token, see the
 * `session` callback in the auth config) is null here, so a caller can never mistake it for "signed in" by
 * testing only that a session object exists.
 */
export async function auth() {
  const session = await nextAuth.auth();
  return session?.user?.id ? session : null;
}
