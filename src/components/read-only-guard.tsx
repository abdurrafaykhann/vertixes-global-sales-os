"use client";

import { useEffect, useState } from "react";

const MESSAGE = "This is a read-only demo account, so changes are switched off. Everything else works.";
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * For read-only accounts only. The server already refuses every change from a Viewer (the request proxy
 * answers 403), but many buttons swallow that failure and simply seem to do nothing, which looks broken to a
 * visitor. This intercepts same-origin requests that would change something, answers them with the same 403
 * the server would, and shows a short, friendly notice. It is a courtesy, never the protection: removing it
 * changes nothing about what a Viewer can do.
 */
export function ReadOnlyGuard({ enabled }: { enabled: boolean }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const original = window.fetch;
    let timer: ReturnType<typeof setTimeout> | undefined;

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : null;
      const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
      const target = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, window.location.href);
      const changes = target.origin === window.location.origin && !SAFE.has(method) && !target.pathname.startsWith("/api/auth/");
      if (!changes) return original(input, init);

      setVisible(true);
      clearTimeout(timer);
      timer = setTimeout(() => setVisible(false), 6000);
      return new Response(JSON.stringify({ error: MESSAGE, problems: [MESSAGE] }), { status: 403, headers: { "Content-Type": "application/json" } });
    };

    return () => {
      window.fetch = original;
      clearTimeout(timer);
    };
  }, [enabled]);

  if (!visible) return null;
  return (
    <div role="status" aria-live="polite" className="fixed bottom-4 left-1/2 z-50 w-[min(92vw,30rem)] -translate-x-1/2 rounded-lg border border-border-strong bg-surface-raised px-4 py-2.5 text-center text-sm shadow-lg">
      {MESSAGE}
    </div>
  );
}
