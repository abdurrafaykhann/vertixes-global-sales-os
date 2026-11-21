import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import { Sidebar } from "@/components/dashboard/sidebar";
import { Topbar } from "@/components/dashboard/topbar";
import { Providers } from "@/components/providers";
import Link from "next/link";
import { isDemoSite } from "@/lib/demo-mode";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  return (
    <Providers readOnly={session.user.role === "VIEWER"}>
      <div className="flex h-screen w-full">
        <Sidebar isAdmin={session.user.role === "ADMIN"} />
        <div className="flex flex-1 flex-col min-w-0">
          <Topbar userName={session.user.name ?? session.user.email ?? "Admin"} isAdmin={session.user.role === "ADMIN"} />
          {isDemoSite() && (
            <p role="note" className="border-b border-border bg-accent/10 px-6 py-2 text-[13px]">
              <strong className="font-semibold">Sample data.</strong> Every company, person and message here is fictional and nothing is ever sent.{" "}
              <Link href="/about-demo" className="underline underline-offset-2">What is real and what is not</Link>
            </p>
          )}
          {session.user.role === "VIEWER" && (
            <p role="status" className="border-b border-border bg-surface px-6 py-2 text-[13px] text-muted">
              You have a read-only account: you can look at everything but can&apos;t make changes.
            </p>
          )}
          <main className="flex-1 overflow-y-auto">{children}</main>
        </div>
      </div>
    </Providers>
  );
}
