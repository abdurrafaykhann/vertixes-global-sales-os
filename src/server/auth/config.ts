import Credentials from "next-auth/providers/credentials";
import type { NextAuthConfig } from "next-auth";
import bcrypt from "bcryptjs";
import { db } from "@/server/db";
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
        if (!user || !valid) {
          await recordLoginFailure(email);
          return null;
        }

        await recordLoginSuccess(user.id, email);
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  ],
  callbacks: {
    session: async ({ session, token }) => {
      if (session.user && token.sub) {
        session.user.id = token.sub;
      }
      return session;
    },
  },
};
