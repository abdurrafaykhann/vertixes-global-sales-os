import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";

/**
 * SSRF-safe, robots-aware fetcher for URLs that originate from lead data
 * (CSV rows, discovery results, scraped links). Audit F-04.
 *
 * Guarantees:
 *  - only http/https, only ports 80/443, no embedded credentials;
 *  - the TCP connection can only be made to a PUBLIC address. The check runs in the
 *    socket's own DNS lookup, so a hostname that resolves to a private address (or
 *    flips between lookups — DNS rebinding) cannot be connected to;
 *  - redirects are followed manually (max 5) and every hop is re-validated;
 *  - hard caps on time, body size and content type;
 *  - robots.txt is honoured (RFC 9309 semantics) when fetchPublicPage is used.
 *
 * Nothing here throws on a bad URL or network failure: callers get `ok: false` and a
 * human-readable `error`, so one bad lead never aborts a batch.
 */

export const CRAWLER_USER_AGENT = "VertixesGlobalResearchBot/1.0 (+internal lead research)";
/** The product token robots.txt groups are matched against (lower-case). */
export const ROBOTS_TOKEN = "vertixesglobalresearchbot";

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_REDIRECTS = 5;
const ROBOTS_TTL_MS = 60 * 60 * 1000;
const ROBOTS_MAX_BYTES = 512 * 1024;
// A robots.txt we couldn't load (timeout/5xx) is still treated as "disallow" (RFC 9309), but only briefly, so one
// slow response doesn't block a site for an hour.
const ROBOTS_FAILURE_TTL_MS = 60 * 1000;

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

// ───────────────────────── address classification ─────────────────────────

function isBlockedIpv4(o: number[]): boolean {
  const [a, b, c] = o;
  if (a === 0 || a === 10 || a === 127) return true; // "this" net, private, loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local incl. cloud metadata 169.254.169.254
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true; // 6to4 relay
  if (a === 192 && b === 168) return true; // private
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

function parseIpv6(input: string): number[] | null {
  let s = input.toLowerCase();
  const zone = s.indexOf("%");
  if (zone !== -1) s = s.slice(0, zone);

  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".")) {
    if (!net.isIPv4(tail)) return null;
    const o = tail.split(".").map(Number);
    s = `${s.slice(0, lastColon + 1)}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }

  const parts = s.split("::");
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(":") : [];
  const rest = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  let groups: string[];
  if (parts.length === 2) {
    const missing = 8 - head.length - rest.length;
    if (missing < 1) return null;
    groups = [...head, ...Array<string>(missing).fill("0"), ...rest];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.some(Number.isNaN) ? null : nums;
}

/** True when `ip` is NOT a publicly routable unicast address (or can't be parsed). */
export function isBlockedAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isBlockedIpv4(ip.split(".").map(Number));
  if (version !== 6) return true; // not an IP → refuse

  const h = parseIpv6(ip);
  if (!h) return true;
  const v4From = (hi: number, lo: number) => [hi >> 8, hi & 255, lo >> 8, lo & 255];

  // ::ffff:a.b.c.d (IPv4-mapped) → judge by the embedded IPv4
  if (h.slice(0, 5).every((x) => x === 0) && h[5] === 0xffff) return isBlockedIpv4(v4From(h[6], h[7]));
  // 64:ff9b::/96 (NAT64) → judge by the embedded IPv4
  if (h[0] === 0x64 && h[1] === 0xff9b && h.slice(2, 6).every((x) => x === 0)) {
    return isBlockedIpv4(v4From(h[6], h[7]));
  }
  // Only global unicast 2000::/3 is allowed at all (rejects ::, ::1, fc00::/7, fe80::/10, ff00::/8 …)
  if ((h[0] & 0xe000) !== 0x2000) return true;
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true; // documentation
  if (h[0] === 0x2001 && h[1] === 0) return true; // Teredo
  if (h[0] === 0x2002) return true; // 6to4
  return false;
}

// ───────────────────────────── URL validation ─────────────────────────────

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".localdomain", ".home.arpa"];

/** Parses and validates a URL; throws UnsafeUrlError if it must not be fetched. */
export function assertSafeUrl(raw: string | URL): URL {
  let url: URL;
  try {
    url = typeof raw === "string" ? new URL(raw) : new URL(raw.toString());
  } catch {
    throw new UnsafeUrlError("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeUrlError(`Blocked protocol: ${url.protocol}`);
  }
  if (url.username || url.password) throw new UnsafeUrlError("URLs with embedded credentials are blocked");
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new UnsafeUrlError(`Blocked port: ${url.port}`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) throw new UnsafeUrlError("Missing host");
  if (host === "localhost" || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new UnsafeUrlError("Blocked internal hostname");
  }
  if (net.isIP(host) && isBlockedAddress(host)) {
    throw new UnsafeUrlError("Blocked non-public IP address");
  }
  return url;
}

/**
 * DNS lookup used by the socket itself. Rejects the connection if ANY resolved address
 * is non-public, closing the check-then-connect (DNS rebinding) gap.
 */
const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    if (!addresses.length) return callback(new UnsafeUrlError("Host did not resolve"), "", 0);
    if (addresses.some((a) => isBlockedAddress(a.address))) {
      return callback(new UnsafeUrlError("Host resolves to a non-public address"), "", 0);
    }
    if (options.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
};

// ─────────────────────────────── fetching ────────────────────────────────

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  userAgent?: string;
  accept?: string;
  /** Response Content-Type must match (when the header is present). */
  allowedContentTypes?: RegExp;
  /** Called before each request (including redirect hops); return a string to abort with that reason. */
  beforeRequest?: (url: URL) => Promise<string | null>;
}

export interface SafeFetchResult {
  ok: boolean;
  status: number | null;
  /** The URL the body came from, after redirects. */
  finalUrl: string;
  contentType: string | null;
  text: string | null;
  truncated: boolean;
  blockedByRobots: boolean;
  error: string | null;
  durationMs: number;
}

interface HopResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  truncated: boolean;
  skippedBody: boolean;
}

function requestOnce(url: URL, opts: Required<Omit<SafeFetchOptions, "beforeRequest">>): Promise<HopResult> {
  return new Promise<HopResult>((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const req = lib.request(
      url,
      {
        method: "GET",
        headers: {
          "user-agent": opts.userAgent,
          accept: opts.accept,
          "accept-encoding": "gzip, deflate, br",
        },
        lookup: guardedLookup,
        agent: false,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const headers = res.headers;

        if (status >= 300 && status < 400 && headers.location) {
          res.resume();
          return done(() => resolve({ status, headers, body: Buffer.alloc(0), truncated: false, skippedBody: true }));
        }

        const contentType = String(headers["content-type"] ?? "");
        if (contentType && !opts.allowedContentTypes.test(contentType)) {
          res.resume();
          return done(() => resolve({ status, headers, body: Buffer.alloc(0), truncated: false, skippedBody: true }));
        }

        let stream: NodeJS.ReadableStream = res;
        const enc = String(headers["content-encoding"] ?? "").toLowerCase();
        if (enc === "gzip" || enc === "x-gzip") stream = res.pipe(zlib.createGunzip());
        else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
        else if (enc === "br") stream = res.pipe(zlib.createBrotliDecompress());

        const chunks: Buffer[] = [];
        let total = 0;
        stream.on("data", (chunk: Buffer | string) => {
          if (settled) return;
          const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
          total += buf.length;
          if (total > opts.maxBytes) {
            const keep = buf.length - (total - opts.maxBytes);
            if (keep > 0) chunks.push(buf.subarray(0, keep));
            done(() =>
              resolve({ status, headers, body: Buffer.concat(chunks), truncated: true, skippedBody: false }),
            );
            req.destroy();
            return;
          }
          chunks.push(buf);
        });
        stream.on("end", () =>
          done(() => resolve({ status, headers, body: Buffer.concat(chunks), truncated: false, skippedBody: false })),
        );
        stream.on("error", (err: Error) => done(() => reject(err)));
      },
    );

    const timer = setTimeout(() => {
      done(() => reject(new Error("Request timed out")));
      req.destroy();
    }, opts.timeoutMs);

    req.on("error", (err) => done(() => reject(err)));
    req.end();
  });
}

function describeError(err: unknown): string {
  if (err instanceof UnsafeUrlError) return err.message;
  const cause = (err as { cause?: unknown } | null)?.cause;
  if (cause instanceof UnsafeUrlError) return cause.message;
  return err instanceof Error ? err.message : "Fetch failed";
}

/** SSRF-safe GET returning decoded text. Never throws. */
export async function safeFetchText(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const started = Date.now();
  const { beforeRequest, ...rest } = options;
  const opts = {
    timeoutMs: rest.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxBytes: rest.maxBytes ?? DEFAULT_MAX_BYTES,
    maxRedirects: rest.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
    userAgent: rest.userAgent ?? CRAWLER_USER_AGENT,
    accept: rest.accept ?? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
    allowedContentTypes: rest.allowedContentTypes ?? /^(text\/|application\/xhtml\+xml)/i,
  };

  const fail = (url: string, error: string, extra: Partial<SafeFetchResult> = {}): SafeFetchResult => ({
    ok: false,
    status: null,
    finalUrl: url,
    contentType: null,
    text: null,
    truncated: false,
    blockedByRobots: false,
    error,
    durationMs: Date.now() - started,
    ...extra,
  });

  let current: URL;
  try {
    current = assertSafeUrl(rawUrl);
  } catch (err) {
    return fail(rawUrl, describeError(err));
  }

  for (let hop = 0; hop <= opts.maxRedirects; hop++) {
    if (beforeRequest) {
      const veto = await beforeRequest(current);
      if (veto) return fail(current.toString(), veto, { blockedByRobots: veto.includes("robots.txt") });
    }

    let res: HopResult;
    try {
      res = await requestOnce(current, opts);
    } catch (err) {
      return fail(current.toString(), describeError(err));
    }

    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      try {
        current = assertSafeUrl(new URL(String(res.headers.location), current));
      } catch (err) {
        return fail(current.toString(), `Unsafe redirect: ${describeError(err)}`);
      }
      continue;
    }

    const contentType = res.headers["content-type"] ? String(res.headers["content-type"]) : null;
    const ok = res.status >= 200 && res.status < 300;
    if (res.skippedBody) {
      return fail(current.toString(), `Unsupported content type: ${contentType ?? "unknown"}`, {
        status: res.status,
        contentType,
      });
    }
    return {
      ok,
      status: res.status,
      finalUrl: current.toString(),
      contentType,
      text: ok ? new TextDecoder("utf-8", { fatal: false }).decode(res.body) : null,
      truncated: res.truncated,
      blockedByRobots: false,
      error: ok ? null : `HTTP ${res.status}`,
      durationMs: Date.now() - started,
    };
  }
  return fail(current.toString(), "Too many redirects");
}

// ─────────────────────────────── robots.txt ──────────────────────────────

export interface RobotsRule {
  allow: boolean;
  pattern: string;
}
export interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
}

/** Parses robots.txt into groups. Unknown directives are ignored. */
export function parseRobots(text: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let lastWasAgent = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (field === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if ((field === "allow" || field === "disallow") && current) {
      if (value === "") continue; // empty Disallow = allow everything; empty Allow = no-op
      current.rules.push({ allow: field === "allow", pattern: value });
    }
  }
  return groups;
}

function patternToRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const escaped = body.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}${anchored ? "$" : ""}`);
}

/** Whether `pathWithQuery` may be fetched by `token` under the parsed groups (longest match wins; Allow wins ties). */
export function robotsAllows(groups: RobotsGroup[], token: string, pathWithQuery: string): boolean {
  const own = groups.filter((g) => g.agents.includes(token));
  const applicable = own.length > 0 ? own : groups.filter((g) => g.agents.includes("*"));
  if (applicable.length === 0) return true;

  let best: { len: number; allow: boolean } | null = null;
  for (const group of applicable) {
    for (const rule of group.rules) {
      if (!patternToRegExp(rule.pattern).test(pathWithQuery)) continue;
      const len = rule.pattern.length;
      if (!best || len > best.len || (len === best.len && rule.allow && !best.allow)) {
        best = { len, allow: rule.allow };
      }
    }
  }
  return best ? best.allow : true;
}

type RobotsEntry = { expires: number; mode: "rules"; groups: RobotsGroup[] } | { expires: number; mode: "allow-all" | "disallow-all" };
const robotsCache = new Map<string, RobotsEntry>();

async function loadRobots(origin: string): Promise<RobotsEntry> {
  const cached = robotsCache.get(origin);
  if (cached && cached.expires > Date.now()) return cached;

  const res = await safeFetchText(`${origin}/robots.txt`, {
    timeoutMs: 8000,
    maxBytes: ROBOTS_MAX_BYTES,
    accept: "text/plain,*/*;q=0.5",
    allowedContentTypes: /./,
  });

  let entry: RobotsEntry;
  const expires = Date.now() + ROBOTS_TTL_MS;
  if (res.ok && res.text !== null) entry = { expires, mode: "rules", groups: parseRobots(res.text) };
  else if (res.status !== null && res.status >= 400 && res.status < 500) entry = { expires, mode: "allow-all" }; // no robots.txt
  else entry = { expires: Date.now() + ROBOTS_FAILURE_TTL_MS, mode: "disallow-all" }; // 5xx / unreachable: RFC 9309 says assume disallow
  robotsCache.set(origin, entry);
  return entry;
}

/** Returns a reason string when robots.txt forbids fetching `url`, otherwise null. */
export async function robotsVeto(url: URL, token: string = ROBOTS_TOKEN): Promise<string | null> {
  if (url.pathname === "/robots.txt") return null;
  const entry = await loadRobots(url.origin);
  if (entry.mode !== "rules") {
    return entry.mode === "allow-all" ? null : "Blocked by robots.txt (robots.txt unavailable)";
  }
  return robotsAllows(entry.groups, token, `${url.pathname}${url.search}`) ? null : "Blocked by robots.txt";
}

/** SSRF-safe fetch of a public web page that also honours robots.txt on every hop. */
export function fetchPublicPage(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  return safeFetchText(rawUrl, {
    ...options,
    beforeRequest: async (url) => (await robotsVeto(url)) ?? (await options.beforeRequest?.(url)) ?? null,
  });
}

/** Test hook. */
export function _clearRobotsCacheForTests(): void {
  robotsCache.clear();
}
