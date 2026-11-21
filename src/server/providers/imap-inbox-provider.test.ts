import { describe, expect, it } from "vitest";
import { ImapInboxProvider, INBOX_MAX_MESSAGES_PER_POLL, type ImapClientLike } from "./imap-inbox-provider";
import { EmailInboxProviderNotConfiguredError } from "./email-inbox-provider";

const READ_ONLY = new Set(["connect", "getMailboxLock", "search", "fetch", "logout", "mailbox"]);

/** A mailbox with the given UIDs. Some are already \Seen (read elsewhere); the provider must not care. */
function fakeMailbox(uids: number[], opts: { uidValidity?: number; failFetch?: boolean } = {}) {
  const calls: string[] = [];
  const searches: Record<string, unknown>[] = [];
  const fetched: string[] = [];
  let released = false;
  let loggedOut = false;
  const state = { seenFlags: new Set(uids.filter((u) => u % 2 === 0)) }; // half already read, never touched

  const impl: ImapClientLike = {
    connect: async () => {},
    getMailboxLock: async () => ({ release: () => { released = true; } }),
    mailbox: { uidValidity: opts.uidValidity ?? 100 },
    search: async (q) => {
      searches.push(q);
      if (typeof q.uid === "string") {
        const start = Number(q.uid.split(":")[0]);
        const highest = Math.max(...uids);
        // Real IMAP: "N:*" includes the highest message even when it is below N.
        return start > highest ? [highest] : uids.filter((u) => u >= start);
      }
      return [...uids];
    },
    fetch: async function* (range) {
      fetched.push(range);
      if (opts.failFetch) throw new Error("connection dropped");
      for (const uid of range.split(",").map(Number)) yield { uid, source: Buffer.from(`Message-ID: <m${uid}@x>\r\n\r\nbody ${uid}`) };
    },
    logout: async () => { loggedOut = true; },
  };

  // Any attempt to use something outside the read-only surface (setting flags, moving, deleting...) throws.
  const client = new Proxy(impl, {
    get(target, prop: string) {
      calls.push(prop);
      if (!READ_ONLY.has(prop)) throw new Error(`The provider tried to use "${prop}", which could modify the mailbox.`);
      return (target as never)[prop];
    },
  });
  return { client, calls, searches, fetched, state, released: () => released, loggedOut: () => loggedOut };
}

const provider = (mb: ReturnType<typeof fakeMailbox>) =>
  new ImapInboxProvider({ host: "imap.example", user: "u", password: "p" }, () => mb.client, () => new Date("2026-03-10T10:00:00Z"));

describe("ImapInboxProvider", () => {
  it("first sync reads everything in the lookback window, including mail that was already read", async () => {
    const mb = fakeMailbox([1, 2, 3, 4, 5]); // 2 and 4 are \Seen
    const r = await provider(mb).fetchNew({ uidValidity: null, lastUid: 0 });
    expect(r.mails.map((m) => m.uid)).toEqual([1, 2, 3, 4, 5]);
    expect(r.uidValidity).toBe("100");
    expect(r.reset).toBe(false);
    expect(mb.searches[0]).toHaveProperty("since");
    expect(mb.searches[0]).not.toHaveProperty("seen"); // never filters on the unread flag
  });

  it("later syncs read only past the cursor, oldest first", async () => {
    const mb = fakeMailbox([3, 4, 5, 6, 7, 8]);
    const r = await provider(mb).fetchNew({ uidValidity: "100", lastUid: 5 });
    expect(r.mails.map((m) => m.uid)).toEqual([6, 7, 8]);
    expect(mb.searches[0]).toEqual({ uid: "6:*" });
  });

  it("with nothing new, the IMAP 'N:*' quirk (returning the newest old message) fetches nothing", async () => {
    const mb = fakeMailbox([1, 2, 3]);
    const r = await provider(mb).fetchNew({ uidValidity: "100", lastUid: 3 });
    expect(r.mails).toEqual([]);
    expect(mb.fetched).toEqual([]);
  });

  it("a changed UIDVALIDITY means the cursor is meaningless: start over and say so", async () => {
    const mb = fakeMailbox([1, 2, 3], { uidValidity: 999 });
    const r = await provider(mb).fetchNew({ uidValidity: "100", lastUid: 3 });
    expect(r.reset).toBe(true);
    expect(r.uidValidity).toBe("999");
    expect(r.mails.map((m) => m.uid)).toEqual([1, 2, 3]);
  });

  it("takes a bounded batch: the newest on a first sync, the oldest after the cursor later", async () => {
    const all = Array.from({ length: 250 }, (_, i) => i + 1);
    const first = await provider(fakeMailbox(all)).fetchNew({ uidValidity: null, lastUid: 0 });
    expect(first.mails).toHaveLength(INBOX_MAX_MESSAGES_PER_POLL);
    expect(first.mails[0].uid).toBe(51);
    expect(first.mails.at(-1)?.uid).toBe(250);

    const later = await provider(fakeMailbox(all)).fetchNew({ uidValidity: "100", lastUid: 10 });
    expect(later.mails).toHaveLength(INBOX_MAX_MESSAGES_PER_POLL);
    expect(later.mails[0].uid).toBe(11);
    expect(later.mails.at(-1)?.uid).toBe(210); // the rest follow on the next poll
  });

  it("only ever uses read operations on the mailbox", async () => {
    const mb = fakeMailbox([1, 2, 3, 4]);
    await provider(mb).fetchNew({ uidValidity: null, lastUid: 0 }); // the Proxy throws on anything else
    expect(mb.calls.every((c) => READ_ONLY.has(c))).toBe(true);
    expect(mb.calls).not.toContain("messageFlagsAdd");
    expect(mb.calls).not.toContain("messageDelete");
    expect(mb.calls).not.toContain("messageMove");
  });

  it("the Proxy really does catch a write (so the test above means something)", () => {
    const mb = fakeMailbox([1]);
    expect(() => (mb.client as unknown as Record<string, unknown>).messageFlagsAdd).toThrow(/modify the mailbox/);
  });

  it("releases the mailbox lock and logs out even when the fetch fails", async () => {
    const mb = fakeMailbox([1, 2], { failFetch: true });
    await expect(provider(mb).fetchNew({ uidValidity: null, lastUid: 0 })).rejects.toThrow("connection dropped");
    expect(mb.released()).toBe(true);
    expect(mb.loggedOut()).toBe(true);
  });

  it("is not configured without credentials", async () => {
    const saved = { ...process.env };
    delete process.env.IMAP_HOST; delete process.env.SMTP_HOST;
    try {
      const p = new ImapInboxProvider();
      expect(p.isConfigured()).toBe(false);
      await expect(p.fetchNew({ uidValidity: null, lastUid: 0 })).rejects.toThrow(EmailInboxProviderNotConfiguredError);
    } finally {
      Object.assign(process.env, saved);
    }
  });
});
