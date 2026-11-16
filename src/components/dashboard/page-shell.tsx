import { PageHeader } from "@/components/ui/page-header";

/** Standard screen frame: consistent padding, title block, and a placeholder for unbuilt sections. */
export function PageShell({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <PageHeader title={title} description={description} actions={actions} />
      {children ?? (
        <div className="rounded-lg border border-dashed border-border-strong p-10 text-center text-sm text-muted">
          Nothing here yet — this section is built in a later phase (see{" "}
          <code className="font-mono text-xs">docs/implementation-plan.md</code>).
        </div>
      )}
    </div>
  );
}
