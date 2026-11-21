import { PageShell } from "@/components/dashboard/page-shell";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { activeVersion } from "@/server/services/crypto";
import { listHealth } from "@/server/services/integrations/health";
import type { HealthStatus } from "@/server/services/integrations/health-state";
import { credentialVersionCounts } from "@/server/services/vault-rotation";
import { CheckNowButton, RotateButton } from "./health-controls";

export const dynamic = "force-dynamic";

const TONE: Record<HealthStatus, BadgeTone> = { HEALTHY: "success", DEGRADED: "warning", DOWN: "danger", UNKNOWN: "neutral", UNCONFIGURED: "neutral" };
const LABEL: Record<HealthStatus, string> = { HEALTHY: "Healthy", DEGRADED: "Degraded", DOWN: "Down", UNKNOWN: "No data yet", UNCONFIGURED: "Not set up" };
const when = (d: Date | null) => (d ? `${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }).format(d)} UTC` : "never");

export default async function IntegrationsPage() {
  const [rows, counts] = await Promise.all([listHealth(), credentialVersionCounts()]);
  const active = activeVersion();
  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  const behind = Object.entries(counts).filter(([v]) => Number(v) !== active).reduce((s, [, n]) => s + n, 0);

  return (
    <PageShell title="Integrations health" description="What the app depends on and whether it is working right now. Checks log in and connect but never send mail or spend AI quota.">
      <Card>
        <CardHeader title="Status" description="One failed check shows as degraded; three in a row shows as down. A single success clears it. Checks also run every 15 minutes in the background." action={<CheckNowButton />} />
        {rows.length === 0 ? (
          <EmptyState title="Nothing has been checked yet" description="Press Check now to test the database, your mailboxes and n8n." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-surface text-xs text-muted">
                <tr>
                  <th scope="col" className="px-5 py-2 font-medium">Integration</th>
                  <th scope="col" className="px-5 py-2 font-medium">Status</th>
                  <th scope="col" className="px-5 py-2 font-medium">Last worked</th>
                  <th scope="col" className="px-5 py-2 font-medium">Last checked</th>
                  <th scope="col" className="px-5 py-2 font-medium">Latest problem</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-t border-border align-top">
                    <th scope="row" className="px-5 py-2 font-medium">{r.label}</th>
                    <td className="px-5 py-2"><Badge tone={TONE[r.status]}>{LABEL[r.status]}</Badge></td>
                    <td className="px-5 py-2 tabular-nums text-muted">{when(r.lastSuccessAt)}{r.latencyMs !== null && r.status === "HEALTHY" && r.latencyMs > 0 ? ` (${r.latencyMs} ms)` : ""}</td>
                    <td className="px-5 py-2 tabular-nums text-muted">{when(r.lastCheckedAt)}</td>
                    <td className="max-w-md px-5 py-2 text-muted">{r.lastError ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Stored credentials"
          description={total === 0 ? "No mailbox passwords are stored yet." : behind === 0 ? `All ${total} stored credentials use encryption key version ${active}.` : `${behind} of ${total} stored credentials are not on the active key version (${active}).`}
          action={<RotateButton disabled={total === 0 || behind === 0} />}
        />
        <div className="space-y-2 px-5 py-4 text-sm text-muted">
          <p>Mailbox passwords are encrypted at rest and never shown again. To change the encryption key without losing anything: add <code>VAULT_KEY_2</code> (32+ random characters), set <code>VAULT_ACTIVE_VERSION=2</code>, redeploy, then press Re-encrypt. Keep the old key set until nothing is left on it.</p>
          <ul className="list-disc pl-5">
            {Object.entries(counts).sort().map(([v, n]) => (
              <li key={v}>Key version {v}: {n} credential{n === 1 ? "" : "s"}{Number(v) === active ? " (active)" : ""}</li>
            ))}
          </ul>
        </div>
      </Card>
    </PageShell>
  );
}
