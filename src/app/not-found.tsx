import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";

// Global 404 for URLs that match no route at all (outside the dashboard shell).
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="font-mono text-sm text-muted">404</p>
      <h1 className="text-[22px] font-semibold tracking-tight">This page doesn&apos;t exist</h1>
      <p className="text-sm text-muted">The address may be mistyped, or the page may have moved.</p>
      <Link href="/overview" className={buttonClasses("primary")}>
        Go to overview
      </Link>
    </main>
  );
}
