"use client";

export function ReportPrintButton() {
  return (
    <button
      onClick={() => window.print()}
      className="print:hidden rounded-md border border-border-strong px-3 py-1.5 text-xs text-muted hover:text-foreground"
    >
      Print / Save as PDF
    </button>
  );
}
