"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { navSections } from "./nav-config";

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="w-60 shrink-0 border-r border-border bg-surface/60 h-full overflow-y-auto">
      <div className="px-5 py-5">
        <span className="text-sm font-semibold tracking-wide">
          VERTIXES <span className="text-accent">GLOBAL</span>
        </span>
      </div>
      <nav className="px-3 pb-6 flex flex-col gap-5">
        {navSections.map((section, i) => (
          <div key={i} className="flex flex-col gap-1">
            {section.label && (
              <div className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted">
                {section.label}
              </div>
            )}
            {section.items.map((item) => {
              const active =
                pathname === item.href || pathname?.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-md px-2.5 py-1.5 text-sm transition-colors ${
                    active
                      ? "bg-surface-raised text-foreground font-medium"
                      : "text-muted hover:text-foreground hover:bg-surface-raised/60"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}
