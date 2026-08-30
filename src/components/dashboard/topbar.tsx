"use client";

import { useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { GlobalSearch } from "./global-search";

export function Topbar({ userName }: { userName: string }) {
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem("theme");
    if (stored === "light" || stored === "dark") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a one-time value from localStorage on mount, not an external subscription
      setTheme(stored);
      document.documentElement.setAttribute("data-theme", stored);
    }
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    window.localStorage.setItem("theme", next);
  }

  return (
    <header className="h-14 shrink-0 border-b border-border flex items-center justify-between px-5">
      <div className="flex items-center gap-4">
        <span className="text-sm text-muted hidden lg:inline">Internal Sales &amp; Agency OS</span>
        <GlobalSearch />
      </div>
      <div className="flex items-center gap-3">
        <button
          onClick={toggleTheme}
          className="text-xs rounded-md border border-border px-2.5 py-1.5 text-muted hover:text-foreground transition-colors"
        >
          {theme === "dark" ? "Light mode" : "Dark mode"}
        </button>
        <span className="text-sm text-muted">{userName}</span>
        <button
          onClick={() => signOut({ callbackUrl: "/login" })}
          className="text-xs rounded-md border border-border px-2.5 py-1.5 text-muted hover:text-foreground transition-colors"
        >
          Sign out
        </button>
      </div>
    </header>
  );
}
