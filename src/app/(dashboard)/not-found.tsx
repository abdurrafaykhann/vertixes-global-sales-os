import Link from "next/link";
import { SearchX } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

// Rendered inside the dashboard shell when a page calls notFound() (e.g. a deleted lead).
export default function DashboardNotFound() {
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <Card>
        <EmptyState
          icon={SearchX}
          title="We couldn't find that"
          description="It may have been deleted or the link may be out of date."
          action={
            <Link href="/overview" className={buttonClasses("primary")}>
              Back to overview
            </Link>
          }
        />
      </Card>
    </div>
  );
}
