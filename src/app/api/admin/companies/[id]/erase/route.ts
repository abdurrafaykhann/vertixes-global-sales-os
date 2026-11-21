import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { assertAdmin, AdminError } from "@/server/services/admin/guard";
import { eraseCompany } from "@/server/services/admin/data-rights";

const schema = z.object({ confirmName: z.string().max(300) });

/**
 * Permanently erases a company and the personal data of the people at it, keeping a do-not-contact entry for
 * each address. Requires the company's exact name as confirmation. This cannot be undone.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    await assertAdmin(userId);
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new AdminError("Type the company's exact name to confirm.");
    return eraseCompany(id, parsed.data.confirmName, userId);
  });
}
