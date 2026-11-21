import { handle } from "@/server/services/outreach-campaigns/http";
import { db } from "@/server/db";

/** People who can own leads and tasks. Only id and name are exposed. */
export async function GET() {
  return handle(async () => ({ users: await db.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }) }));
}
