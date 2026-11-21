import Credentials from "next-auth/providers/credentials";
import type { NextAuthConfig } from "next-auth";
import bcrypt from "bcryptjs";
import { db } from "@/server/db";
import { checkSession } from "./session-check";
import {
  countRecentLoginFailures,
  isLockedOut,
  recordLoginFailure,
  recordLoginSuccess,
} from "./login-throttle";

let dummyHash: string | null = null;
async function getDummyHash(): Promise<string> {
  dummyHash ??= await bcrypt.hash("not-a-real-password", 10);
  return dummyHash;
}

export const authConfig: NextAuthConfig = {
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (credentials) => {
        const email = credentials?.email as string | undefined;
        const password = credentials?.password as string | undefined;
        if (!email || !password) return null;

        // Refuse before doing any password work once an account is over the failure limit.
        if (isLockedOut(await countRecentLoginFailures(email))) return null;

        const user = await db.user.findUnique({ where: { email } });

        // Always run one bcrypt comparison — against a dummy hash when the user doesn't
        // exist — so response time doesn't reveal which emails have accounts.
        const hash = user?.passwordHash ?? (await getDummyHash());
        const valid = await bcrypt.compare(password, hash);
        // A deactivated account can never sign in, and the same generic failure is recorded so it is
        // indistinguishable from a wrong password.
        if (!user || !valid || user.disabledAt) {
          await recordLoginFailure(email);
          return null;
        }

        await recordLoginSuccess(user.id, email);
        return { id: user.id, email: user.email, name: user.name, role: user.role, sv: user.sessionVersion };
      },
    }),
  ],
  callbacks: {
    jwt: async ({ token, user }) => {
      if (user) {
        token.role = user.role;
        token.sv = user.sv;
      }
      return token;
    },
    // Runs on every session read: the user must still exist, be active and match the token's session
    // version, and their role comes from the database, not the token. Otherwise there is no session at all,
    // so every `session?.user` check in pages and routes fails closed.
    session: async ({ session, token }) => {
      const user = token.sub ? await db.user.findUnique({ where: { id: token.sub }, select: { role: true, disabledAt: true, sessionVersion: true } }) : null;
      const verdict = checkSession(typeof token.sv === "number" ? token.sv : undefined, user, token.role);
      // `user: undefined` must be explicit: server-side auth() merges the token's own user underneath whatever
      // this returns, so merely omitting `user` would leave a revoked session signed in.
      if (!verdict.ok || !token.sub) return { user: undefined, expires: session.expires } as unknown as typeof session;
      session.user.id = token.sub;
      session.user.role = verdict.role;
      return session;
    },
  },
};
