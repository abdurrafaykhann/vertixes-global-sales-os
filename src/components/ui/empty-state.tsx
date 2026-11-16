import type { LucideIcon } from "lucide-react";

/** An empty list should say what to do next, not just that it is empty. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      {Icon && (
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface text-muted">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
      )}
      <div>
        <p className="text-sm font-medium">{title}</p>
        {description && <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}
