/**
 * CSV export. Two things matter and both are easy to get wrong:
 *
 * 1. Quoting: a cell containing a comma, quote or newline is quoted, with embedded quotes doubled (RFC 4180).
 * 2. Formula injection: spreadsheets treat a cell starting with = + - @ (or a tab / carriage return) as a
 *    formula. A company name like "=HYPERLINK(...)" typed into a lead would otherwise run when someone opens the
 *    export. Such cells get a leading apostrophe, which every spreadsheet shows as plain text.
 */

export type CsvCell = string | number | boolean | Date | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(v: CsvCell): string {
  if (v === null || v === undefined) return "";
  let s = v instanceof Date ? v.toISOString() : typeof v === "boolean" ? (v ? "true" : "false") : String(v);
  // A negative NUMBER is not a formula; only text that merely begins with a sign is.
  if (typeof v !== "number" && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: CsvCell[][]): string {
  const lines = [headers, ...rows].map((r) => r.map(csvCell).join(","));
  // CRLF line endings per RFC 4180, and a BOM so Excel reads UTF-8 names correctly.
  return "﻿" + lines.join("\r\n") + "\r\n";
}
