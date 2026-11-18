import { promises as dns } from "dns";

/**
 * Cheap, honest email checks. We check syntax, whether it's a shared/role mailbox, and whether the domain
 * can receive mail at all (MX/A record). We do NOT probe the mailbox over SMTP and we never guess
 * addresses, so "MX found" means "the domain accepts mail", not "this mailbox exists".
 */

export type MxStatus = "UNCHECKED" | "MX_FOUND" | "NO_MX" | "INVALID_SYNTAX";

const ROLE_LOCALPARTS = new Set([
  "info", "contact", "hello", "hi", "office", "admin", "administrator", "enquiries", "enquiry", "inquiries", "inquiry",
  "sales", "support", "help", "service", "team", "mail", "reception", "bookings", "booking", "reservations",
  "accounts", "billing", "marketing", "press", "media", "jobs", "careers", "hr", "webmaster", "postmaster", "noreply", "no-reply",
]);

export function isRoleAccount(email: string): boolean {
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  return ROLE_LOCALPARTS.has(local);
}

const SYNTAX = /^[a-z0-9._%+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/i;

export function emailDomain(email: string): string | null {
  const m = SYNTAX.exec(email.trim());
  return m ? m[1].toLowerCase() : null;
}

export interface MxResolver {
  resolveMx(domain: string): Promise<{ exchange: string }[]>;
  resolveAddress(domain: string): Promise<string[]>;
}

const defaultResolver: MxResolver = {
  resolveMx: (d) => dns.resolveMx(d),
  resolveAddress: (d) => dns.resolve4(d),
};

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("dns timeout")), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

export interface EmailCheck {
  status: MxStatus;
  isRole: boolean;
}

/** A definite "no records" answer is NO_MX; a timeout/transient failure stays UNCHECKED rather than guessing. */
export async function checkEmail(email: string, resolver: MxResolver = defaultResolver, timeoutMs = 8000): Promise<EmailCheck> {
  // One retry on a transient failure: a cold resolver can take several seconds on the first lookup.
  const first = await checkOnce(email, resolver, timeoutMs);
  return first.status === "UNCHECKED" ? checkOnce(email, resolver, timeoutMs) : first;
}

async function checkOnce(email: string, resolver: MxResolver, timeoutMs: number): Promise<EmailCheck> {
  const domain = emailDomain(email);
  const isRole = isRoleAccount(email);
  if (!domain) return { status: "INVALID_SYNTAX", isRole };
  try {
    const mx = await withTimeout(resolver.resolveMx(domain), timeoutMs);
    if (mx.length > 0) return { status: "MX_FOUND", isRole };
    return await fallbackA(domain, resolver, timeoutMs, isRole);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENODATA" || code === "ENOTFOUND") return fallbackA(domain, resolver, timeoutMs, isRole);
    return { status: "UNCHECKED", isRole };
  }
}

// RFC 5321: with no MX record, a domain with an address record can still receive mail.
async function fallbackA(domain: string, resolver: MxResolver, timeoutMs: number, isRole: boolean): Promise<EmailCheck> {
  try {
    const addrs = await withTimeout(resolver.resolveAddress(domain), timeoutMs);
    return { status: addrs.length > 0 ? "MX_FOUND" : "NO_MX", isRole };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENODATA" || code === "ENOTFOUND") return { status: "NO_MX", isRole };
    return { status: "UNCHECKED", isRole };
  }
}
