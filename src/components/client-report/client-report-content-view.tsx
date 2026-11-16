import type { ClientReportContent } from "@/lib/validation/reports";

const IMPROVEMENT_STYLES: Record<string, string> = {
  HIGH: "bg-success/10 text-success",
  MEDIUM: "bg-warning/10 text-warning",
  LOW: "bg-border text-muted",
};

export function ClientReportContentView({
  content,
  ctaUrl,
  ctaHref,
}: {
  content: ClientReportContent;
  /** True CTA destination (unused directly — ctaHref is what renders, so click-tracking can wrap it). */
  ctaUrl: string | null;
  ctaHref: string;
}) {
  return (
    <div className="flex flex-col gap-10 max-w-2xl mx-auto">
      {/* Cover */}
      <section className="text-center py-12 border-b border-border">
        <div className="text-sm tracking-[0.3em] text-accent font-semibold">VERTIXES GLOBAL</div>
        <h1 className="text-2xl font-semibold mt-4">Business &amp; Digital Opportunity Report</h1>
        <p className="text-muted mt-3">Prepared for {content.companyName}</p>
        <p className="text-sm text-muted mt-1">{content.reportDate}</p>
      </section>

      {/* 01 Executive Overview */}
      <section>
        <h2 className="text-xs font-semibold tracking-wider text-muted mb-2">
          01 — EXECUTIVE OVERVIEW
        </h2>
        <p className="leading-relaxed">{content.executiveOverview}</p>
      </section>

      {/* 02 What We Observed */}
      {content.observations.length > 0 && (
        <section>
          <h2 className="text-xs font-semibold tracking-wider text-muted mb-3">
            02 — WHAT WE OBSERVED
          </h2>
          <div className="flex flex-col gap-4">
            {content.observations.map((o, i) => (
              <div key={i} className="border-l-2 border-accent/40 pl-4">
                <p className="font-medium">{o.observation}</p>
                <p className="text-sm text-muted mt-1">{o.whyItMatters}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 03 Opportunity Areas */}
      {content.opportunityAreas.length > 0 && (
        <section>
          <h2 className="text-xs font-semibold tracking-wider text-muted mb-3">
            03 — OPPORTUNITY AREAS
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {content.opportunityAreas.map((a, i) => (
              <div key={i} className="rounded-lg border border-border bg-surface-raised p-3 flex items-center justify-between">
                <span className="font-medium text-sm">{a.area}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${IMPROVEMENT_STYLES[a.potentialImprovement]}`}
                >
                  {a.potentialImprovement}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 04 Website Review */}
      <section>
        <h2 className="text-xs font-semibold tracking-wider text-muted mb-2">
          04 — WEBSITE REVIEW
        </h2>
        {content.websiteReview.hasWebsite ? (
          <>
            <p className="leading-relaxed">{content.websiteReview.summary}</p>
            {content.websiteReview.topIssues.length > 0 && (
              <ul className="list-disc list-inside mt-2 text-sm text-muted">
                {content.websiteReview.topIssues.map((issue, i) => (
                  <li key={i}>{issue}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="leading-relaxed">
            No existing website was identified during our review. {content.websiteReview.summary}
          </p>
        )}
      </section>

      {/* Digital Experience Opportunity */}
      {content.hasWebsiteOpportunity && content.websiteOpportunityDetails && (
        <section className="rounded-lg border border-accent/30 bg-accent/5 p-5">
          <h2 className="text-xs font-semibold tracking-wider text-accent mb-2">
            DIGITAL EXPERIENCE OPPORTUNITY
          </h2>
          <ul className="list-disc list-inside text-sm mb-2">
            {content.websiteOpportunityDetails.issues.map((issue, i) => (
              <li key={i}>{issue}</li>
            ))}
          </ul>
          <p className="text-sm text-muted">{content.websiteOpportunityDetails.whyItMatters}</p>
          <p className="text-sm mt-2">{content.websiteOpportunityDetails.recommendedDirection}</p>
        </section>
      )}

      {/* 05 Recommended Solution */}
      {content.recommendedSolution && (
        <section>
          <h2 className="text-xs font-semibold tracking-wider text-muted mb-2">
            05 — RECOMMENDED SOLUTION
          </h2>
          <h3 className="text-lg font-medium">{content.recommendedSolution.name}</h3>
          <p className="text-sm text-muted mt-1">{content.recommendedSolution.whatItDoes}</p>
          {content.recommendedSolution.problemsAddressed.length > 0 && (
            <div className="mt-3">
              <p className="text-sm font-medium">Addresses:</p>
              <ul className="list-disc list-inside text-sm text-muted">
                {content.recommendedSolution.problemsAddressed.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-sm mt-3">{content.recommendedSolution.workflowFit}</p>
          {content.recommendedSolution.integrations.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-3">
              {content.recommendedSolution.integrations.map((i) => (
                <span key={i} className="rounded-full bg-surface px-2.5 py-1 text-xs text-muted">
                  {i}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 06 How It Could Work */}
      {content.howItWorks.length > 0 && (
        <section>
          <h2 className="text-xs font-semibold tracking-wider text-muted mb-3">
            06 — HOW IT COULD WORK
          </h2>
          <div className="flex flex-col items-center gap-1">
            {content.howItWorks.map((step, i) => (
              <div key={i} className="flex flex-col items-center">
                <div className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium">
                  {step}
                </div>
                {i < content.howItWorks.length - 1 && <div className="text-muted py-1">↓</div>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 07 Case Study */}
      {content.caseStudy && (
        <section>
          <h2 className="text-xs font-semibold tracking-wider text-muted mb-2">
            07 — RELEVANT EXAMPLE
          </h2>
          <div className="rounded-lg border border-border bg-surface-raised p-4">
            <p className="text-sm">
              <span className="font-medium">Problem: </span>
              {content.caseStudy.problem}
            </p>
            <p className="text-sm mt-1">
              <span className="font-medium">Solution: </span>
              {content.caseStudy.solution}
            </p>
            <p className="text-sm mt-2 text-accent font-medium">{content.caseStudy.approvedClaim}</p>
          </div>
        </section>
      )}

      {/* 08 Next Step */}
      <section className="text-center py-8 border-t border-border">
        <p className="text-muted max-w-md mx-auto">{content.nextStepMessage}</p>
        {ctaUrl ? (
          <a
            href={ctaHref}
            className="inline-block mt-5 rounded-md bg-accent text-accent-foreground font-medium px-6 py-3 text-sm no-underline"
          >
            {content.ctaLabel}
          </a>
        ) : (
          <p className="mt-5 text-xs text-muted/70">
            (Configure CLIENT_REPORT_CTA_URL to enable the call-to-action button)
          </p>
        )}
      </section>
    </div>
  );
}
