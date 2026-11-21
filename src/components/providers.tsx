"use client";

import { SessionProvider } from "next-auth/react";
import { ReadOnlyGuard } from "./read-only-guard";

export function Providers({ children, readOnly = false }: { children: React.ReactNode; readOnly?: boolean }) {
  return (
    <SessionProvider>
      <ReadOnlyGuard enabled={readOnly} />
      {children}
    </SessionProvider>
  );
}
