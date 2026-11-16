"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

// Error boundary for every dashboard route. In this Next.js version the recovery callback is `retry`.
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // The raw message can contain server internals, so only a reference id is shown.
  const digest = (error as { digest?: string } | null)?.digest;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <Card>
        <EmptyState
          icon={TriangleAlert}
          title="Something went wrong on this page"
          description={`Your data is safe. Try again, and if it keeps happening, note the reference below.${digest ? ` Reference: ${digest}` : ""}`}
          action={
            <Button variant="primary" onClick={() => retry()}>
              Try again
            </Button>
          }
        />
      </Card>
    </div>
  );
}
