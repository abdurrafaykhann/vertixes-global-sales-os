import net from "node:net";

/**
 * A minimal in-process SMTP server for tests: accepts any login, stores every message, never delivers
 * anywhere. Lets an end-to-end test exercise the real SmtpProvider (nodemailer, headers, footer) with no
 * Docker, no network and no third-party service, so it behaves the same on a laptop and in CI.
 */
export interface CapturedMail {
  from: string;
  to: string[];
  raw: string;
  /** Header names are lower-cased. */
  headers: Record<string, string>;
  /** The message body with any quoted-printable encoding decoded. */
  body: string;
}

function decodeQuotedPrintable(s: string): string {
  return s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
}

function parse(raw: string, from: string, to: string[]): CapturedMail {
  const split = raw.indexOf("\r\n\r\n");
  const head = split === -1 ? raw : raw.slice(0, split);
  const body = split === -1 ? "" : raw.slice(split + 4);
  const headers: Record<string, string> = {};
  // Unfold continuation lines first.
  for (const line of head.replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
  }
  const qp = /quoted-printable/i.test(headers["content-transfer-encoding"] ?? "");
  return { from, to, raw, headers, body: qp ? decodeQuotedPrintable(body) : body };
}

export async function startSmtpSink(): Promise<{ port: number; mails: CapturedMail[]; close: () => Promise<void> }> {
  const mails: CapturedMail[] = [];
  const sockets = new Set<net.Socket>();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    let buffer = "";
    let mode: "command" | "data" | "auth-plain" | "auth-user" | "auth-pass" = "command";
    let from = "";
    let to: string[] = [];
    let data = "";
    const reply = (s: string) => socket.write(`${s}\r\n`);
    reply("220 sink ESMTP ready");

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        if (mode === "data") {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) {
            data += buffer;
            buffer = "";
            // Keep the tail so a terminator split across chunks is still found.
            if (data.length > 5) {
              buffer = data.slice(-4);
              data = data.slice(0, -4);
            }
            return;
          }
          data += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          mails.push(parse(data.replace(/\r\n\.\./g, "\r\n."), from, to));
          data = "";
          to = [];
          mode = "command";
          reply("250 2.0.0 queued");
          continue;
        }
        const nl = buffer.indexOf("\r\n");
        if (nl === -1) return;
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);

        if (mode === "auth-plain") { mode = "command"; reply("235 2.7.0 ok"); continue; }
        if (mode === "auth-user") { mode = "auth-pass"; reply("334 UGFzc3dvcmQ6"); continue; }
        if (mode === "auth-pass") { mode = "command"; reply("235 2.7.0 ok"); continue; }

        const cmd = line.toUpperCase();
        if (cmd.startsWith("EHLO")) { socket.write("250-sink\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n"); }
        else if (cmd.startsWith("HELO")) reply("250 sink");
        else if (cmd.startsWith("AUTH PLAIN")) {
          if (line.trim().split(/\s+/).length > 2) reply("235 2.7.0 ok");
          else { mode = "auth-plain"; reply("334 "); }
        } else if (cmd.startsWith("AUTH LOGIN")) { mode = "auth-user"; reply("334 VXNlcm5hbWU6"); }
        else if (cmd.startsWith("MAIL FROM")) { from = line.replace(/^MAIL FROM:\s*<?([^>\s]*)>?.*$/i, "$1"); to = []; reply("250 ok"); }
        else if (cmd.startsWith("RCPT TO")) { to.push(line.replace(/^RCPT TO:\s*<?([^>\s]*)>?.*$/i, "$1")); reply("250 ok"); }
        else if (cmd === "DATA") { mode = "data"; data = ""; reply("354 end with <CRLF>.<CRLF>"); }
        else if (cmd === "RSET") reply("250 ok");
        else if (cmd === "NOOP") reply("250 ok");
        else if (cmd === "QUIT") { reply("221 bye"); socket.end(); return; }
        else reply("502 not implemented");
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as net.AddressInfo).port;
  return {
    port,
    mails,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
