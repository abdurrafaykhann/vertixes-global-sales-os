export function PageShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6 p-8">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted mt-1">{description}</p>
      </div>
      {children ?? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted">
          Nothing here yet — this section is built in a later phase (see{" "}
          <code className="text-xs">docs/implementation-plan.md</code>).
        </div>
      )}
    </div>
  );
}
