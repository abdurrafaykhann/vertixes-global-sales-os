import type { ResearchReportRow } from "./research-types";

const TIER_STYLES: Record<string, string> = {
  CONFIRMED_OBSERVATION: "bg-success/10 text-success",
  STRONG_INFERENCE: "bg-accent/10 text-accent",
  WEAK_INFERENCE: "bg-warning/10 text-warning",
};

const TIER_LABELS: Record<string, string> = {
  CONFIRMED_OBSERVATION: "Confirmed observation",
  STRONG_INFERENCE: "Strong inference",
  WEAK_INFERENCE: "Weak inference",
};

function ScoreBar({ label, score }: { label: string; score: number | null }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-24 text-muted shrink-0">{label}</span>
      {score === null ? (
        <span className="text-muted">not measured</span>
      ) : (
        <>
          <div className="flex-1 h-1.5 rounded-full bg-surface overflow-hidden">
            <div
              className={`h-full rounded-full ${
                score >= 70 ? "bg-success" : score >= 40 ? "bg-warning" : "bg-danger"
              }`}
              style={{ width: `${score}%` }}
            />
          </div>
          <span className="w-8 text-right font-medium">{score}</span>
        </>
      )}
    </div>
  );
}

export function ResearchReportView({ report }: { report: ResearchReportRow }) {
  const audit = report.websiteAudit;

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold tracking-tight">Company Summary</h2>
          {report.researchConfidence !== null && (
            <span className="text-xs text-muted">
              Research confidence: <span className="font-medium">{report.researchConfidence}%</span>
            </span>
          )}
        </div>
        <p className="text-sm text-muted">{report.summary || "No summary produced."}</p>
      </div>

      <div className="rounded-lg border border-border bg-surface-raised p-4 grid grid-cols-2 gap-4">
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wider text-muted mb-1">
            Business Model
          </h3>
          <p className="text-sm">{report.businessModel || "Unknown"}</p>
        </div>
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wider text-muted mb-1">
            Target Customers
          </h3>
          <p className="text-sm">{report.targetCustomers || "Unknown"}</p>
        </div>
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wider text-muted mb-1">Services</h3>
          <p className="text-sm">{report.services || "Unknown"}</p>
        </div>
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wider text-muted mb-1">
            Customer Experience
          </h3>
          <p className="text-sm">{report.customerExperience || "Unknown"}</p>
        </div>
        {report.observedProcesses && report.observedProcesses.length > 0 && (
          <div>
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted mb-1">
              Observed Processes
            </h3>
            <ul className="text-sm list-disc list-inside text-muted">
              {report.observedProcesses.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        )}
        {report.technology && report.technology.length > 0 && (
          <div>
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted mb-1">
              Technology
            </h3>
            <ul className="text-sm list-disc list-inside text-muted">
              {report.technology.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {report.automationOpportunities && report.automationOpportunities.length > 0 && (
          <div className="col-span-2">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted mb-1">
              Potential Automation Opportunities
            </h3>
            <ul className="text-sm list-disc list-inside text-muted">
              {report.automationOpportunities.map((o, i) => (
                <li key={i}>{o}</li>
              ))}
            </ul>
          </div>
        )}
        {report.unknowns.length > 0 && (
          <div className="col-span-2">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted mb-1">
              Unknown / Could Not Determine
            </h3>
            <ul className="text-sm list-disc list-inside text-muted/80">
              {report.unknowns.map((u, i) => (
                <li key={i}>{u}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {audit && (
        <div className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-tight">Website Audit</h2>
            {audit.overallScore !== null && (
              <span className="text-lg font-semibold">{audit.overallScore}/100</span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
            <ScoreBar label="Design" score={audit.designScore} />
            <ScoreBar label="UX" score={audit.uxScore} />
            <ScoreBar label="Mobile" score={audit.mobileScore} />
            <ScoreBar label="Performance" score={audit.performanceScore} />
            <ScoreBar label="Conversion" score={audit.conversionScore} />
            <ScoreBar label="Content" score={audit.contentScore} />
            <ScoreBar label="Trust" score={audit.trustScore} />
            <ScoreBar label="Technical" score={audit.technicalScore} />
          </div>
          {audit.topProblems && audit.topProblems.length > 0 && (
            <div>
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted mb-1">
                Top Problems
              </h3>
              <ol className="text-sm list-decimal list-inside">
                {audit.topProblems.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ol>
            </div>
          )}
          {audit.recommendedImprovements && audit.recommendedImprovements.length > 0 && (
            <div>
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted mb-1">
                Recommended Improvements
              </h3>
              <ol className="text-sm list-decimal list-inside">
                {audit.recommendedImprovements.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ol>
            </div>
          )}
          {audit.methodologyNote && (
            <p className="text-xs text-muted/70 border-t border-border pt-2">
              {audit.methodologyNote}
            </p>
          )}
        </div>
      )}

      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <h2 className="text-sm font-semibold tracking-tight mb-3">
          Problems / Opportunities ({report.problems.length})
        </h2>
        {report.problems.length === 0 ? (
          <p className="text-sm text-muted">
            No problems met the confidence bar — the system does not invent problems to justify a
            sale.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {report.problems.map((p) => (
              <div key={p.id} className="rounded-md border border-border p-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium">{p.statement}</p>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${TIER_STYLES[p.confidenceTier]}`}
                  >
                    {TIER_LABELS[p.confidenceTier]} · {p.confidence}%
                  </span>
                </div>
                {p.whyItMatters && (
                  <p className="text-xs text-muted mt-1.5">
                    <span className="font-medium text-foreground/80">Why it matters:</span>{" "}
                    {p.whyItMatters}
                  </p>
                )}
                {p.potentialImpact && (
                  <p className="text-xs text-muted mt-1">
                    <span className="font-medium text-foreground/80">Potential impact:</span>{" "}
                    {p.potentialImpact}
                  </p>
                )}
                {p.evidence.length > 0 && (
                  <div className="mt-2 flex flex-col gap-1">
                    {p.evidence.map(({ evidence }) => (
                      <p key={evidence.id} className="text-xs text-muted/80">
                        Evidence: {evidence.statement}
                        {evidence.sourceUrl && (
                          <>
                            {" — "}
                            <a
                              href={evidence.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-accent hover:underline"
                            >
                              source
                            </a>
                          </>
                        )}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <h2 className="text-sm font-semibold tracking-tight mb-3">
          Recommended Solutions ({report.solutionMatches.length})
        </h2>
        {report.solutionMatches.length === 0 ? (
          <p className="text-sm text-muted">
            No confident match was found in the current Agent Inventory.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {report.solutionMatches.map((m) => (
              <div key={m.id} className="rounded-md border border-border p-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium">
                    {m.rank === 1 ? "Primary: " : "Alternative: "}
                    {m.agent.name}
                  </p>
                  <span className="shrink-0 rounded-full bg-accent/10 text-accent px-2 py-0.5 text-[11px] font-medium">
                    {m.matchScore}% match
                  </span>
                </div>
                <p className="text-xs text-muted mt-1">{m.reasoning}</p>
                {m.problem && (
                  <p className="text-xs text-muted/80 mt-1">
                    Addresses: {m.problem.statement}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {report.salesIntelligence && (
        <div className="rounded-lg border border-warning/30 bg-warning/5 p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-tight">Internal Sales Intelligence</h2>
            <span className="text-[10px] uppercase tracking-wider text-warning font-medium">
              Internal only — never shown to the client
            </span>
          </div>
          <p className="text-sm">
            <span className="text-muted">Opportunity score:</span>{" "}
            <span className="font-medium">{report.salesIntelligence.opportunityScore}/100</span>
          </p>
          <p className="text-sm">
            <span className="text-muted">Sales angle:</span> {report.salesIntelligence.salesAngle}
          </p>
          {report.salesIntelligence.primaryProblem && (
            <p className="text-sm">
              <span className="text-muted">Primary problem:</span>{" "}
              {report.salesIntelligence.primaryProblem.statement}
            </p>
          )}
          {report.salesIntelligence.secondaryProblem && (
            <p className="text-sm">
              <span className="text-muted">Secondary problem:</span>{" "}
              {report.salesIntelligence.secondaryProblem.statement}
            </p>
          )}
          <p className="text-sm">
            <span className="text-muted">Recommended CTA:</span>{" "}
            {report.salesIntelligence.recommendedCta}
          </p>
          {report.salesIntelligence.talkingPoints.length > 0 && (
            <div>
              <span className="text-sm text-muted">Talking points:</span>
              <ul className="text-sm list-disc list-inside">
                {report.salesIntelligence.talkingPoints.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          )}
          {report.salesIntelligence.likelyObjections.length > 0 && (
            <div>
              <span className="text-sm text-muted">Likely objections:</span>
              <ul className="text-sm list-disc list-inside">
                {report.salesIntelligence.likelyObjections.map((o, i) => (
                  <li key={i}>
                    <span className="font-medium">{o.objection}</span> — {o.response}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {report.salesIntelligence.internalNotes && (
            <p className="text-xs text-muted/80 border-t border-warning/20 pt-2">
              {report.salesIntelligence.internalNotes}
            </p>
          )}
        </div>
      )}

      <div className="rounded-lg border border-border bg-surface-raised p-4">
        <h2 className="text-sm font-semibold tracking-tight mb-3">All Evidence ({report.evidence.length})</h2>
        {report.evidence.length === 0 ? (
          <p className="text-sm text-muted">No evidence recorded.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {report.evidence.map((e) => (
              <li key={e.id} className="text-xs text-muted flex justify-between gap-3">
                <span>{e.statement}</span>
                <span className="shrink-0 text-muted/70">
                  {e.sourceType.replaceAll("_", " ").toLowerCase()} · {e.confidence}%
                  {e.sourceUrl && (
                    <>
                      {" · "}
                      <a
                        href={e.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-accent hover:underline"
                      >
                        source
                      </a>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
