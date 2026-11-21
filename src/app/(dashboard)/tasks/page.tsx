import Link from "next/link";
import { PageShell } from "@/components/dashboard/page-shell";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { auth } from "@/server/auth";
import { isOverdue, listTasks, type TaskView } from "@/server/services/crm/tasks-notes";
import { TaskList } from "./task-list";

export const dynamic = "force-dynamic";

const TABS: { view: TaskView; label: string }[] = [
  { view: "mine", label: "Mine" },
  { view: "overdue", label: "Overdue" },
  { view: "all", label: "Everyone's open tasks" },
  { view: "done", label: "Done" },
];

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view: raw } = await searchParams;
  const view = (TABS.find((t) => t.view === raw)?.view ?? "mine") as TaskView;
  const session = await auth();
  const tasks = await listTasks(view, session?.user?.id ?? null);

  return (
    <PageShell title="Tasks" description="Things to do on leads, with who is doing them and when. Add tasks from a lead's page.">
      <nav aria-label="Task views" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.view}
            href={t.view === "mine" ? "/tasks" : `/tasks?view=${t.view}`}
            aria-current={t.view === view ? "page" : undefined}
            className={`rounded-md border px-3 py-1.5 text-sm ${t.view === view ? "border-border-strong bg-surface-raised font-medium" : "border-border text-muted hover:text-foreground"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <Card>
        {tasks.length === 0 ? (
          <EmptyState title={view === "done" ? "Nothing completed yet" : view === "overdue" ? "Nothing overdue" : "No open tasks"} description="Add a task from a lead's page to keep track of the next step." />
        ) : (
          <TaskList
            tasks={tasks.map((t) => ({
              id: t.id,
              title: t.title,
              dueAt: t.dueAt?.toISOString() ?? null,
              doneAt: t.doneAt?.toISOString() ?? null,
              assigneeName: t.assignee?.name ?? null,
              leadId: t.lead?.id ?? null,
              companyName: t.lead?.company.name ?? null,
              overdue: isOverdue(t),
            }))}
          />
        )}
      </Card>
    </PageShell>
  );
}
