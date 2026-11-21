import { handle } from "@/server/services/outreach-campaigns/http";
import { listTasks, type TaskView } from "@/server/services/crm/tasks-notes";

const VIEWS: TaskView[] = ["mine", "all", "overdue", "done"];

export async function GET(req: Request) {
  const v = new URL(req.url).searchParams.get("view") as TaskView | null;
  return handle(async (userId) => ({ tasks: await listTasks(v && VIEWS.includes(v) ? v : "mine", userId) }));
}
