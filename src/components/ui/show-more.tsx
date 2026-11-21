"use client";

import { Button } from "./button";

/** Pages a long list on screen: render `visible` rows and offer to reveal more, so thousands of rows stay fast. */
export const PAGE_STEP = 100;

export function ShowMore({ total, shown, onMore }: { total: number; shown: number; onMore: () => void }) {
  if (total <= shown) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3 text-[13px] text-muted">
      <span aria-live="polite">Showing {Math.min(shown, total).toLocaleString("en-GB")} of {total.toLocaleString("en-GB")}</span>
      <Button size="sm" variant="secondary" onClick={onMore}>Show {Math.min(PAGE_STEP * 2, total - shown).toLocaleString("en-GB")} more</Button>
    </div>
  );
}
