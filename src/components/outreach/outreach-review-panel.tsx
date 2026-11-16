"use client";

import { useState } from "react";
import type { OutreachReviewData } from "./outreach-review-types";

const RELEVANCE_STYLES: Record<string, string> = {
  HIGH: "bg-success/10 text-success",
  MEDIUM: "bg-warning/10 text-warning",
  LOW: "bg-surface text-muted",
};

const ANGLE_LABELS: Record<string, string> = {
  OPPORTUNITY: "Opportunity",
  PROBLEM: "Problem",
  INSIGHT: "Insight",
};

const FRAMEWORK_LABELS: Record<string, string> = {
  OBSERVATION: "Observation",
  QUESTION: "Question",
  AI_RETROFIT: "AI Retrofit",
  WEBSITE_DIGITAL: "Website / Digital",
  HIRING_SIGNAL: "Hiring Signal",
};

const DIMENSION_LABELS: Record<string, string> = {
  evidence: "Evidence",
  relevance: "Relevance",
  personalization: "Personalization",
  opportunity: "Opportunity",
  vertixesFit: "Vertixes Fit",
  naturalness: "Naturalness",
  brevity: "Brevity",
  cta: "CTA",
  hype: "Hype",
  fabrication: "Fabrication",
  spamRisk: "Spam Risk",
  repetition: "Repetition",
};

/**
 * The evidence/strategy review UI a human uses to actually verify a
 * draft before approving it — not just the finished email text. See
 * docs/workflows.md §Outreach review UI. Shared between the queue
 * table's expanded row and the lead-detail Outreach panel so the two
 * surfaces never drift apart.
 */
export function OutreachReviewPanel({ data }: { data: OutreachReviewData }) {
  const [showVariants, setShowVariants] = useState(false);
  const { strategy, qualityCheck, variants } = data;

  return (
    <div className="flex flex-col gap-4 text-sm">
      {strategy && (
        <div className="grid grid-cols-2 gap-x-6 gap-y-3">
          <div className="col-span-2">
            <div className="text-[11px] uppercase tracking-wide text-muted mb-1">Why this lead</div>
            <p>{strategy.opportunitySummary}</p>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-muted mb-1">Signal</div>
            <p>{strategy.signal}</p>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-muted mb-1">Evidence</div>
            <p>
              {strategy.evidenceStatement}
              {strategy.evidenceSourceUrl && (
                <>
                  {" "}
                  <a
                    href={strategy.evidenceSourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent hover:underline"
                  >
                    source
                  </a>
                </>
              )}
            </p>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-muted mb-1">Solution</div>
            <p>{strategy.vertixesSolution}</p>
            {strategy.additionalCapabilities.length > 0 && (
              <ul className="mt-1 text-xs text-muted list-disc list-inside">
                {strategy.additionalCapabilities.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-muted mb-1">Contact</div>
            <p>
              {data.contact ? `${data.contact.name}${data.contact.jobTitle ? ` · ${data.contact.jobTitle}` : ""}` : "—"}{" "}
              <span
                className={`ml-1 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${RELEVANCE_STYLES[strategy.decisionMakerRelevance]}`}
              >
                {strategy.decisionMakerRelevance.charAt(0) + strategy.decisionMakerRelevance.slice(1).toLowerCase()} relevance
              </span>
            </p>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-muted mb-1">Outreach angle</div>
            <p>
              {strategy.outreachAngle}
              {data.angle && (
                <span className="ml-1.5 text-xs text-muted">
                  ({ANGLE_LABELS[data.angle]}{data.framework ? ` · ${FRAMEWORK_LABELS[data.framework] ?? data.framework}` : ""})
                </span>
              )}
            </p>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-muted mb-1">Confidence</div>
            <p>{strategy.confidence}/100</p>
          </div>
        </div>
      )}

      <div className="rounded-md bg-surface p-3">
        <div className="font-medium mb-1">{data.subject}</div>
        <p className="whitespace-pre-wrap text-muted">{data.body}</p>
      </div>

      {data.subjectCandidates && data.subjectCandidates.length > 1 && (
        <div>
          <div className="text-[11px] uppercase tracking-wide text-muted mb-1">Other subject lines considered</div>
          <ul className="text-xs text-muted list-disc list-inside">
            {data.subjectCandidates
              .filter((s) => s !== data.subject)
              .map((s) => (
                <li key={s}>{s}</li>
              ))}
          </ul>
        </div>
      )}

      {qualityCheck && (
        <div>
          <div className="text-[11px] uppercase tracking-wide text-muted mb-1.5">
            Quality control — {qualityCheck.passed ? "passed" : "failed"}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(qualityCheck.dimensions).map(([key, d]) => (
              <span
                key={key}
                title={d.note}
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  d.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger"
                }`}
              >
                {DIMENSION_LABELS[key] ?? key}
              </span>
            ))}
          </div>
        </div>
      )}

      {variants.length > 1 && (
        <div>
          <button onClick={() => setShowVariants((v) => !v)} className="text-xs text-accent">
            {showVariants ? "Hide" : "Show"} other angles considered ({variants.length - 1})
          </button>
          {showVariants && (
            <div className="mt-2 flex flex-col gap-2">
              {variants
                .filter((v) => !v.selected)
                .map((v) => (
                  <div key={v.id} className="rounded-md border border-border p-3 text-xs">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium">
                        {ANGLE_LABELS[v.angle]} · {FRAMEWORK_LABELS[v.framework] ?? v.framework}
                      </span>
                      <span className="text-muted">Score {v.score}/100</span>
                    </div>
                    <div className="text-muted mb-1">{v.scoreReasoning}</div>
                    <div className="font-medium">{v.subject}</div>
                    <p className="whitespace-pre-wrap text-muted mt-1">{v.body}</p>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
