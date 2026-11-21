import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    role?: string;
    sv?: number;
  }
  interface Session {
    user: {
      id: string;
      /** Read from the database on every session read, never trusted from the token. */
      role: "ADMIN" | "MEMBER" | "VIEWER";
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    /** Role at sign-in. Used only by the request proxy for a fast first check; the database is authoritative. */
    role?: string;
    /** The user's sessionVersion at sign-in. A mismatch with the database means the token is revoked. */
    sv?: number;
  }
}
