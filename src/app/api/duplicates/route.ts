import { handle } from "@/server/services/outreach-campaigns/http";
import { findDuplicateGroups } from "@/server/services/crm/duplicates";
import { listMergeRecords } from "@/server/services/crm/merge";

export async function GET() {
  return handle(async () => ({ groups: await findDuplicateGroups(), merges: await listMergeRecords() }));
}
