import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import { PageShell } from "@/components/dashboard/page-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { listUsers } from "@/server/services/admin/users";
import { CreateUserForm, UserRowControls } from "./user-controls";

export const dynamic = "force-dynamic";

const ROLE_HELP = "Administrators manage people, secrets and settings. Members do the day-to-day work. Viewers can look but not change anything.";
const date = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "medium" }).format(d);

export default async function UsersPage() {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") redirect("/overview");
  const users = await listUsers();

  return (
    <PageShell title="Users" description={ROLE_HELP}>
      <Card>
        <CardHeader title="People with access" description="Changing someone's role, deactivating them or resetting their password signs them out everywhere straight away. Nobody can be deleted here, so their history stays intact." />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-surface text-xs text-muted">
              <tr>
                <th scope="col" className="px-5 py-2 font-medium">Person</th>
                <th scope="col" className="px-5 py-2 font-medium">Status</th>
                <th scope="col" className="px-5 py-2 font-medium">Added</th>
                <th scope="col" className="px-5 py-2 font-medium">Manage</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t border-border align-top">
                  <th scope="row" className="px-5 py-2 font-medium">
                    {u.name}
                    <span className="block text-xs font-normal text-muted">{u.email}</span>
                  </th>
                  <td className="px-5 py-2">{u.disabledAt ? <Badge tone="neutral">Deactivated</Badge> : <Badge tone="success">Active</Badge>}</td>
                  <td className="px-5 py-2 tabular-nums text-muted">{date(u.createdAt)}</td>
                  <td className="px-5 py-2">
                    <UserRowControls id={u.id} name={u.name} role={u.role} disabled={u.disabledAt !== null} isSelf={u.id === session.user.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <CardHeader title="Add a person" description="You choose their first password and pass it on yourself. It is never emailed or shown again, and they can't be asked to change it here, so pick a long one and ask them to keep it private." />
        <CreateUserForm />
      </Card>
    </PageShell>
  );
}
