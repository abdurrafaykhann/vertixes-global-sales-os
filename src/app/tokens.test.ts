import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guards the design tokens against contrast regressions. Reads the real values from
 * globals.css (so editing a colour there is checked automatically) and applies WCAG 2.x:
 * 4.5:1 for text, 3:1 for UI components such as control borders.
 */
const css = fs.readFileSync(path.join(__dirname, "globals.css"), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`selector not found: ${selector}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  const out: Record<string, string> = {};
  for (const m of css.slice(open + 1, close).matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})/g)) out[m[1]] = m[2];
  return out;
}

const THEMES = {
  light: block(":root {"),
  dark: block(':root[data-theme="dark"]'),
};

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (rgb: number[]) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(hex(a)), lum(hex(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (fg: string, bg: string, a: number) =>
  "#" + hex(fg).map((c, i) => Math.round(c * a + hex(bg)[i] * (1 - a)).toString(16).padStart(2, "0")).join("");

describe.each(Object.entries(THEMES))("%s theme tokens", (_name, t) => {
  const SURFACES = ["background", "surface", "surface-raised"];

  it("declares every token the tests rely on", () => {
    for (const k of [...SURFACES, "foreground", "muted", "accent", "accent-foreground", "success", "success-foreground", "warning", "danger", "danger-foreground", "info", "border-strong"]) {
      expect(t[k], k).toBeDefined();
    }
  });

  it.each(SURFACES)("foreground and muted text meet 4.5:1 on %s", (s) => {
    expect(ratio(t.foreground, t[s])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(t.muted, t[s])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["background", "surface-raised"])("accent text meets 4.5:1 on %s", (s) => {
    expect(ratio(t.accent, t[s])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["accent", "success", "danger"])("on-colour text on a solid %s button meets 4.5:1", (k) => {
    expect(ratio(t[`${k}-foreground`], t[k])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["success", "warning", "danger", "info", "accent"])("%s text on its 12% tint meets 4.5:1", (k) => {
    expect(ratio(t[k], mix(t[k], t["surface-raised"], 0.12))).toBeGreaterThanOrEqual(4.5);
  });

  it("neutral pills (muted on surface) meet 4.5:1", () => {
    expect(ratio(t.muted, t.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(SURFACES)("control borders meet 3:1 on %s", (s) => {
    expect(ratio(t["border-strong"], t[s])).toBeGreaterThanOrEqual(3);
  });
});
