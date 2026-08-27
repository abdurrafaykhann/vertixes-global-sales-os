/**
 * Client report CTA is configured via env vars, same pattern as every
 * other integration in this app (see settings/page.tsx). If unset, we
 * show an honest placeholder rather than inventing a booking link.
 */
export function getReportCtaConfig() {
  const url = process.env.CLIENT_REPORT_CTA_URL?.trim();
  const label = process.env.CLIENT_REPORT_CTA_LABEL?.trim();
  return {
    configured: Boolean(url),
    url: url || null,
    label: label || "Book a Consultation",
  };
}
