"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { adminNavSection, navSections as baseSections } from "./nav-config";

export function Brand() {
  return (
    <Link href="/overview" className="flex items-center gap-2.5 px-2">
      <span
        aria-hidden
        className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-[13px] font-bold text-accent-foreground"
      >
        V
      </span>
      <span className="text-[15px] font-semibold tracking-tight">Vertixes</span>
    </Link>
  );
}

/** The navigation list, shared by the desktop sidebar and the mobile drawer. */
export function NavList({ onNavigate, isAdmin = false }: { onNavigate?: () => void; isAdmin?: boolean }) {
  const pathname = usePathname();
  const navSections = isAdmin ? [...baseSections, adminNavSection] : baseSections;
  // The most specific match wins, so /outreach/campaigns highlights "Outreach campaigns", not also "Outreach".
  const activeHref = navSections
    .flatMap((s) => s.items.map((i) => i.href))
    .filter((h) => pathname === h || pathname?.startsWith(h + "/"))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <nav aria-label="Main" className="flex flex-col gap-5 px-3 pb-6">
      {navSections.map((section, i) => (
        <div key={i} className="flex flex-col gap-0.5">
          {section.label && (
            <div className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
              {section.label}
            </div>
          )}
          {section.items.map((item) => {
            const active = item.href === activeHref;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13.5px] transition-colors",
                  active
                    ? "bg-surface-raised font-medium text-foreground shadow-[inset_0_0_0_1px_var(--border)]"
                    : "text-muted hover:bg-surface-raised/70 hover:text-foreground",
                )}
              >
                <Icon className={cn("h-4 w-4 shrink-0", active ? "text-accent" : "")} aria-hidden />
                {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function Sidebar({ isAdmin = false }: { isAdmin?: boolean }) {
  return (
    <aside className="hidden h-full w-60 shrink-0 overflow-y-auto border-r border-border bg-surface md:block">
      <div className="px-3 py-5">
        <Brand />
      </div>
      <NavList isAdmin={isAdmin} />
    </aside>
  );
}
