import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import { Sidebar } from "@/components/dashboard/sidebar";
import { Topbar } from "@/components/dashboard/topbar";
import { Providers } from "@/components/providers";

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
