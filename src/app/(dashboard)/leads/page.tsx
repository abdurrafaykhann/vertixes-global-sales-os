import { Suspense } from "react";
import { LeadsTable } from "./leads-table";

export default function LeadsPage() {
  return (
    <Suspense>
      <LeadsTable />
    </Suspense>
  );
}
