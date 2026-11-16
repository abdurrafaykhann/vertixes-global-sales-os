"use client";

import { useCallback, useEffect, useState } from "react";
import { CaseStudyForm } from "./case-study-form";
import type { CaseStudyRow } from "./case-study-type";
import type { AgentRow } from "../agents/agent-type";

export function CaseStudiesView() {
  const [caseStudies, setCaseStudies] = useState<CaseStudyRow[]>([]);
  const [agents, setAgents] = useState<AgentRow[]>([]);

  const load = useCallback(async () => {
    const [csRes, agentsRes] = await Promise.all([
      fetch("/api/case-studies"),
      fetch("/api/agents"),
    ]);
    const csData = await csRes.json();
    const agentsData = await agentsRes.json();
    setCaseStudies(csData.caseStudies ?? []);
    setAgents(agentsData.agents ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  return (
    <div className="flex flex-col gap-6 p-8">
      <div>
        <h1 className="text-xl font-semibold">Case Studies</h1>
        <p className="text-sm text-muted mt-1">
          Approved, citable case studies. The Sales Strategy and Outreach agents may only quote the
          claims recorded here — never invent results.
        </p>
      </div>

      <CaseStudyForm agents={agents} onCreated={load} />

      <div className="flex flex-col gap-3">
        {caseStudies.length === 0 && (
          <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
            No case studies yet.
          </div>
        )}
        {caseStudies.map((cs) => (
          <div key={cs.id} className="rounded-lg border border-border bg-surface-raised p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="font-medium">{cs.title}</h2>
              <span className="text-xs text-muted">
                {cs.clientName} · {cs.industry}
              </span>
            </div>
            <p className="text-sm text-muted">
              <span className="text-foreground">Problem:</span> {cs.problem}
            </p>
            <p className="text-sm text-muted">
              <span className="text-foreground">Solution:</span> {cs.solution}
            </p>
            <p className="text-sm text-muted">
              <span className="text-foreground">Results:</span> {cs.results}
            </p>
            {cs.approvedClaims.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {cs.approvedClaims.map((claim) => (
                  <span
                    key={claim}
                    className="rounded-full bg-success/10 text-success text-[11px] px-2 py-0.5"
                  >
                    {claim}
                  </span>
                ))}
              </div>
            )}
            {cs.agents.length > 0 && (
              <p className="text-xs text-muted pt-1">
                Related agents: {cs.agents.map((a) => a.agent.name).join(", ")}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
