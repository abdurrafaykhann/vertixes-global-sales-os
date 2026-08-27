/**
 * Shared normalization helpers used by every lead-ingestion path (CSV,
 * manual, future n8n) so "example.com", "www.example.com", and
 * "https://www.example.com/" are always recognized as the same
 * company instead of creating near-duplicate records.
 */
export function normalizeDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  let value = input.trim().toLowerCase();
  if (!value) return null;

  if (!/^[a-z]+:\/\//.test(value)) value = `https://${value}`;

  try {
    const url = new URL(value);
    let host = url.hostname;
    if (host.startsWith("www.")) host = host.slice(4);
    return host || null;
  } catch {
    return null;
  }
}

export function normalizeEmail(input: string | null | undefined): string | null {
  if (!input) return null;
  const value = input.trim().toLowerCase();
  return value || null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

export function isPlausibleUrlOrDomain(value: string): boolean {
  return normalizeDomain(value) !== null;
}

const CONTROL_CHARS_RE = new RegExp(
  "[" + String.fromCharCode(0) + "-" + String.fromCharCode(8) +
    String.fromCharCode(11) + String.fromCharCode(12) +
    String.fromCharCode(14) + "-" + String.fromCharCode(31) +
    String.fromCharCode(127) + "]",
  "g",
);

/**
 * Strips control characters, and guards against CSV/formula injection
 * if this text is ever exported back out to CSV/Excel: a leading =, +,
 * -, or @ can be interpreted as a formula by spreadsheet software.
 * Prefixing with a single quote neutralizes it while keeping the value
 * visually intact.
 */
export function sanitizeCsvText(value: string): string {
  const trimmed = value.replace(CONTROL_CHARS_RE, "").trim();
  if (/^[=+\-@]/.test(trimmed)) return `'${trimmed}`;
  return trimmed;
}
