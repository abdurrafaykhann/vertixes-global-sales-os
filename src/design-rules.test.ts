import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Regression guards for design bugs that were found and fixed by hand. Each rule names the
 * mistake and why it is wrong, so a failure explains itself.
 */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sourceFiles(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

const files = sourceFiles(path.join(__dirname)).map((f) => ({ f, src: fs.readFileSync(f, "utf8") }));

const RULES: { name: string; pattern: RegExp; why: string }[] = [
  {
    name: "hard-coded white/black text",
    pattern: /\btext-(white|black)\b/,
    why: "Fixed colours break in the other theme (white on the light dark-mode accent was 2.3:1). Use text-accent-foreground / text-success-foreground / text-danger-foreground.",
  },
  {
    name: "muted text on the border colour",
    pattern: /bg-border text-muted/,
    why: "muted on the decorative border colour is ~4.2:1. Neutral pills use bg-surface.",
  },
  {
    name: "faded muted text",
    pattern: /text-muted\/(60|70|80|90)\b/,
    why: "muted at reduced opacity falls to ~2.9:1. Use text-muted at full strength.",
  },
  {
    name: "conflicting letter-spacing utilities",
    pattern: /tracking-tight[^"`]*tracking-(wide|wider)|tracking-(wide|wider)[^"`]*tracking-tight/,
    why: "Two letter-spacing classes on one element fight; which wins depends on CSS order.",
  },
  {
    name: "decorative border colour used as text",
    pattern: /\btext-border(?![-\w])/,
    why: "The border token is ~1.3:1 as text. Decorative glyphs should be aria-hidden and use border-strong.",
  },
];

describe("design rules", () => {
  it.each(RULES)("no $name", ({ pattern, why }) => {
    const hits = files
      .filter(({ f }) => !f.endsWith(".test.ts") && !f.endsWith(".test.tsx"))
      .flatMap(({ f, src }) =>
        src.split("\n").flatMap((line, i) => (pattern.test(line) ? [`${path.relative(__dirname, f)}:${i + 1}`] : [])),
      );
    expect(hits, `${why}\nFound in: ${hits.join(", ")}`).toEqual([]);
  });
});
