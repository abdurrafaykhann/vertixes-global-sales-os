import { db } from "@/server/db";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { solutionMatchResultSchema } from "@/lib/validation/reports";

/**
 * Ranks real Agent Inventory records (status ACTIVE only) against a
 * company's Problems. The AI is only ever shown agents that actually
 * exist — it picks a slug from the list it's given and that slug is
 * validated against the DB before any SolutionMatch row is created, so
 * it is structurally impossible to invent a product.
 */
export async function ensureSolutionMatches(companyId: string, researchReportId: string) {
  const existing = await db.solutionMatch.findMany({
    where: { researchReportId },
    orderBy: { rank: "asc" },
    include: { agent: true, problem: true },
  });
  if (existing.length > 0) return existing;

  const [problems, agents] = await Promise.all([
    db.problem.findMany({ where: { researchReportId }, orderBy: { confidence: "desc" } }),
    db.agent.findMany({ where: { status: "ACTIVE" } }),
  ]);

  if (agents.length === 0) return [];

  const ai = await getAIProvider();

  const problemList =
    problems.length > 0
      ? problems.map((p, i) => `[${i}] ${p.statement} — ${p.whyItMatters ?? ""}`).join("\n")
      : "(no confirmed problems were identified for this company)";

  const agentList = agents
    .map(
      (a) =>
        `- slug: ${a.slug} | name: ${a.name} | category: ${a.category} | capabilities: ${a.capabilities.join(", ")} | solves: ${a.problemsSolved.join(", ")} | industries: ${a.industries.join(", ")}`,
    )
    .join("\n");

  const systemPrompt = [
    "You match a company's identified problems to Vertixes Global's real product inventory.",
    "You may ONLY recommend agents from the exact list of slugs given below — never invent a",
    "product, capability, or slug that isn't listed. Only return an empty matches array if truly",
    "none of the listed agents relate at all to any listed problem — if at least one agent is a",
    "plausible (even partial) fit for a problem, include it with an honest matchScore that reflects",
    "how strong the fit actually is (a partial fit might be matchScore 40-60, not 0). Prefer",
    "including a reasonable candidate over returning nothing.",
    "Respond with JSON matching the given schema only.",
  ].join(" ");

  const userMessage = [
    "Numbered problems:",
    problemList,
    "",
    "Available agents:",
    agentList,
  ].join("\n");

  let result;
  try {
    const res = await ai.complete({
      task: "solution.match",
      systemPrompt,
      messages: [{ role: "user", content: userMessage }],
      responseSchema: solutionMatchResultSchema,
    });
    result = res.parsed!;
  } catch (err) {
    console.error(`Solution matching failed for company ${companyId}:`, err);
    return [];
  }

  const agentBySlug = new Map(agents.map((a) => [a.slug, a]));
  const created = [];
  let rank = 1;
  for (const m of result.matches) {
    const agent = agentBySlug.get(m.agentSlug);
    if (!agent) continue; // never trust an unrecognized slug

    const problemIndex = m.relatedProblemIndexes.find((i) => i >= 0 && i < problems.length);
    const problem = problemIndex !== undefined ? problems[problemIndex] : undefined;

    const row = await db.solutionMatch.create({
      data: {
        companyId,
        researchReportId,
        agentId: agent.id,
        problemId: problem?.id,
        matchScore: m.matchScore,
        reasoning: m.reasoning,
        rank: rank++,
      },
      include: { agent: true, problem: true },
    });
    created.push(row);
  }

  return created;
}
