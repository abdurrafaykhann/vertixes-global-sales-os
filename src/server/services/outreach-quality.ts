/**
 * Hard gate applied before a draft can reach Pending Approval — see
 * docs/workflows.md §Outreach quality rules. Pure/testable: no AI call,
 * no DB access, just pattern matching against the actual text.
 */

const BANNED_PHRASES: { label: string; pattern: RegExp }[] = [
  { label: "Dear Sir/Madam", pattern: /dear\s+sir\s*\/?\s*madam/i },
  { label: "Hope you're doing well", pattern: /hope\s+you'?re\s+doing\s+well/i },
  { label: "I came across your amazing company", pattern: /i\s+came\s+across\s+your\s+amazing\s+company/i },
  // Generic template-sounding AI sales language, beyond the three exact
  // examples given in the spec.
  { label: "I hope this email finds you well", pattern: /i\s+hope\s+this\s+email\s+finds\s+you\s+well/i },
  { label: "I wanted to reach out", pattern: /i\s+wanted\s+to\s+reach\s+out/i },
  { label: "In today's fast-paced world", pattern: /in\s+today'?s\s+fast[- ]paced\s+world/i },
  { label: "Take your business to the next level", pattern: /take\s+your\s+business\s+to\s+the\s+next\s+level/i },
  { label: "I'm reaching out because", pattern: /i'?m\s+reaching\s+out\s+because/i },
];

// Catches unfilled template artifacts like "[Your Name]" or a model
// literally echoing a schema field name into the body (observed in
// testing: "...at [citedFactIndexes][2]..."). A real send must never
// contain a bracketed placeholder.
const PLACEHOLDER_PATTERN = /\[[A-Za-z][^[\]]{0,60}\]/;

// Exported standalone so other AI-generated, customer-facing text (e.g.
// a website concept's redesign pitch) can be checked for the same
// unfilled-template-artifact failure mode without pulling in the
// outreach-specific banned-phrase/cited-fact checks below.
export function hasPlaceholderText(text: string): boolean {
  return PLACEHOLDER_PATTERN.test(text);
}

export interface QualityCheckResult {
  passed: boolean;
  bannedPhraseHits: string[];
  hasCitedFact: boolean;
  hasPlaceholder: boolean;
}

export function checkOutreachQuality(
  text: string,
  citedFactCount: number,
  extraBannedPhrases: string[] = [],
): QualityCheckResult {
  const bannedPhraseHits = [
    ...BANNED_PHRASES.filter((p) => p.pattern.test(text)).map((p) => p.label),
    // User-trained additions from Settings — plain substring match
    // (case-insensitive), not a regex, since these are typed in free
    // text by a non-developer.
    ...extraBannedPhrases.filter((phrase) => phrase.trim() && text.toLowerCase().includes(phrase.toLowerCase())),
  ];
  const hasCitedFact = citedFactCount > 0;
  const hasPlaceholder = PLACEHOLDER_PATTERN.test(text);
  return {
    passed: bannedPhraseHits.length === 0 && hasCitedFact && !hasPlaceholder,
    bannedPhraseHits,
    hasCitedFact,
    hasPlaceholder,
  };
}
