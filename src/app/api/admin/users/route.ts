import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { assertAdmin, AdminError } from "@/server/services/admin/guard";
import { createUser, listUsers } from "@/server/services/admin/users";

export async function GET() {
  return handle(async (userId) => {
    await assertAdmin(userId);
    return { users: await listUsers() };
  });
}

const schema = z.object({ email: z.string().max(200), name: z.string().max(200), role: z.enum(["ADMIN", "MEMBER", "VIEWER"]), password: z.string().max(200) });

/** The administrator chooses the first password and passes it on themselves; it is never emailed or shown again. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    await assertAdmin(userId);
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new AdminError("Give an email, a name, a role and a password.");
    return { user: await createUser(parsed.data, userId) };
  }, 201);
}
