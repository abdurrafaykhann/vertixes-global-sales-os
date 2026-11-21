import { handle } from "@/server/services/outreach-campaigns/http";
import { approveStepTemplate, CampaignValidationError } from "@/server/services/outreach-campaigns/service";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string; step: string }> }) {
  const { id, step } = await params;
  return handle(async (userId) => {
    const stepIndex = Number(step);
    if (!Number.isInteger(stepIndex)) throw new CampaignValidationError(["Invalid step."]);
    return { step: await approveStepTemplate(id, stepIndex, userId) };
  });
}
