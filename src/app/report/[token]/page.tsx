import { notFound } from "next/navigation";
import { getPublicClientReportByToken } from "@/server/services/client-report";
import { clientReportContentSchema } from "@/lib/validation/reports";
import { ClientReportContentView } from "@/components/client-report/client-report-content-view";
import { ReportPrintButton } from "./report-print-button";

export default async function PublicReportPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const clientReport = await getPublicClientReportByToken(token);
  if (!clientReport) notFound();

  const parsed = clientReportContentSchema.safeParse(clientReport.publishedVersion!.content);
  if (!parsed.success) notFound();

  const ctaHref = clientReport.ctaUrl ? `/report/${token}/cta` : "#";

  return (
    <div className="min-h-screen bg-background">
      <div className="print:hidden sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur px-6 py-3 flex justify-end">
        <ReportPrintButton />
      </div>
      <div className="px-6 py-10">
        <ClientReportContentView content={parsed.data} ctaUrl={clientReport.ctaUrl} ctaHref={ctaHref} />
      </div>
      <footer className="print:hidden text-center text-xs text-muted/60 py-8">
        Prepared privately for {clientReport.company.name} by Vertixes Global.
      </footer>
    </div>
  );
}
