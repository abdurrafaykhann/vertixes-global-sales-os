import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertSafeUrl,
  isBlockedAddress,
  parseRobots,
  robotsAllows,
  safeFetchText,
  UnsafeUrlError,
} from "./safe-fetch";

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1",
    "127.1.2.3",
    "10.0.0.5",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254", // cloud metadata
    "100.64.0.1", // CGNAT
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "ff02::1",
    "::ffff:127.0.0.1", // IPv4-mapped loopback
    "::ffff:7f00:1", // same, hex form
    "::ffff:169.254.169.254",
    "64:ff9b::7f00:1", // NAT64 wrapping loopback
    "2001:db8::1",
    "2002:7f00:1::1", // 6to4
  ])("blocks %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])(
    "allows public address %s",
    (ip) => {
      expect(isBlockedAddress(ip)).toBe(false);
    },
  );

  it("refuses anything that is not an IP literal", () => {
    expect(isBlockedAddress("example.com")).toBe(true);
    expect(isBlockedAddress("")).toBe(true);
  });
});

describe("assertSafeUrl", () => {
  it.each([
    ["file:///etc/passwd", "protocol"],
    ["ftp://example.com/", "protocol"],
    ["gopher://example.com/", "protocol"],
    ["http://user:pass@example.com/", "credentials"],
    ["http://example.com:8080/", "port"],
    ["http://example.com:22/", "port"],
    ["http://localhost/", "hostname"],
    ["http://app.localhost/", "hostname"],
    ["http://printer.local/", "hostname"],
    ["http://db.internal/", "hostname"],
    ["http://127.0.0.1/", "IP"],
    ["http://[::1]/", "IP"],
    ["http://169.254.169.254/latest/meta-data/", "IP"],
    ["http://2130706433/", "IP"], // decimal form of 127.0.0.1
    ["http://0x7f.0.0.1/", "IP"], // hex octet form
    ["http://017700000001/", "IP"], // octal form
    ["not a url", "Invalid"],
  ])("rejects %s", (url) => {
    expect(() => assertSafeUrl(url)).toThrow(UnsafeUrlError);
  });

  it("accepts ordinary public URLs", () => {
    expect(assertSafeUrl("https://example.com/about?x=1").hostname).toBe("example.com");
    expect(assertSafeUrl("http://example.com:80/").hostname).toBe("example.com");
    expect(assertSafeUrl("https://example.com:443/").hostname).toBe("example.com");
  });
});

describe("safeFetchText refuses internal targets", () => {
  let server: http.Server;
  let port: number;
  let hits = 0;

  beforeAll(async () => {
    server = http.createServer((_req, res) => {
      hits++;
      res.setHeader("content-type", "text/html");
      res.end("<html>secret internal page</html>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("never connects to a loopback server", async () => {
    const res = await safeFetchText(`http://127.0.0.1:${port}/`);
    expect(res.ok).toBe(false);
    expect(res.text).toBeNull();
    expect(res.error).toMatch(/blocked/i);
    expect(hits).toBe(0); // the server must never have received a request
  });

  it("never connects when the hostname is 'localhost'", async () => {
    const res = await safeFetchText(`http://localhost:${port}/`);
    expect(res.ok).toBe(false);
    expect(hits).toBe(0);
  });

  it("returns an error object instead of throwing on garbage input", async () => {
    const res = await safeFetchText("javascript:alert(1)");
    expect(res.ok).toBe(false);
    expect(res.error).toBeTruthy();
  });
});

describe("robots.txt parsing and matching", () => {
  const token = "vertixesglobalresearchbot";

  it("allows everything when there are no rules", () => {
    expect(robotsAllows(parseRobots(""), token, "/anything")).toBe(true);
    expect(robotsAllows(parseRobots("User-agent: *\nDisallow:"), token, "/anything")).toBe(true);
  });

  it("honours Disallow for the wildcard group", () => {
    const g = parseRobots("User-agent: *\nDisallow: /private/");
    expect(robotsAllows(g, token, "/private/page")).toBe(false);
    expect(robotsAllows(g, token, "/public/page")).toBe(true);
  });

  it("blocks the whole site on 'Disallow: /'", () => {
    const g = parseRobots("User-agent: *\nDisallow: /");
    expect(robotsAllows(g, token, "/")).toBe(false);
    expect(robotsAllows(g, token, "/contact")).toBe(false);
  });

  it("prefers a group that names our crawler over the wildcard group", () => {
    const g = parseRobots(
      ["User-agent: *", "Disallow: /", "", `User-agent: ${token}`, "Disallow: /admin"].join("\n"),
    );
    expect(robotsAllows(g, token, "/contact")).toBe(true);
    expect(robotsAllows(g, token, "/admin/x")).toBe(false);
  });

  it("applies longest-match and lets Allow win a tie", () => {
    const g = parseRobots("User-agent: *\nDisallow: /docs/\nAllow: /docs/public/");
    expect(robotsAllows(g, token, "/docs/secret")).toBe(false);
    expect(robotsAllows(g, token, "/docs/public/a")).toBe(true);
    const tie = parseRobots("User-agent: *\nDisallow: /x\nAllow: /x");
    expect(robotsAllows(tie, token, "/x")).toBe(true);
  });

  it("supports * and $ wildcards", () => {
    const g = parseRobots("User-agent: *\nDisallow: /*.pdf$\nDisallow: /tmp*/cache");
    expect(robotsAllows(g, token, "/a/b.pdf")).toBe(false);
    expect(robotsAllows(g, token, "/a/b.pdf?x=1")).toBe(true);
    expect(robotsAllows(g, token, "/tmp123/cache")).toBe(false);
  });

  it("ignores comments, blank lines and unknown directives", () => {
    const g = parseRobots("# hi\nUser-agent: * # everyone\nCrawl-delay: 10\nSitemap: https://x/s.xml\nDisallow: /no # nope\n");
    expect(robotsAllows(g, token, "/no")).toBe(false);
    expect(robotsAllows(g, token, "/yes")).toBe(true);
  });

  it("groups consecutive User-agent lines together", () => {
    const g = parseRobots("User-agent: foo\nUser-agent: *\nDisallow: /shared");
    expect(robotsAllows(g, token, "/shared")).toBe(false);
  });
});
