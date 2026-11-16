import { getIntegrationStatuses } from "@/server/services/integrations";
import { PageShell } from "@/components/dashboard/page-shell";
import { DemoDataControls } from "./demo-data-controls";
import { OpportunityScoringControls } from "./opportunity-scoring-controls";
import { GooglePlacesControls } from "./google-places-controls";
import { OutreachControls } from "./outreach-controls";
import { ConversationControls } from "./conversation-controls";
import { EmailAccountsControls } from "./email-accounts-controls";
import { OutreachTrainingControls } from "./outreach-training-controls";

export default function SettingsPage() {
  const integrations = getIntegrationStatuses();

  return (
    <PageShell
      title="Settings"
      description="Provider configuration status. Secrets are never shown here — set them as environment variables and this page reflects reality."
    >
      <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
        <table className="w-full text-sm min-w-[900px]">
          <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left font-medium px-4 py-3">Integration</th>
              <th className="text-left font-medium px-4 py-3">Type</th>
              <th className="text-left font-medium px-4 py-3">Env vars</th>
              <th className="text-left font-medium px-4 py-3">Required from</th>
              <th className="text-left font-medium px-4 py-3">Cost</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {integrations.map((row) => (
              <tr key={row.name} className="border-t border-border">
                <td className="px-4 py-3 font-medium">{row.name}</td>
                <td className="px-4 py-3 text-muted">{row.type}</td>
                <td className="px-4 py-3 text-muted font-mono text-xs">
                  {row.envVars.join(", ")}
                </td>
                <td className="px-4 py-3 text-muted">{row.requiredFromPhase}</td>
                <td className="px-4 py-3">
                  <span
                    className={`text-xs font-medium ${
                      row.cost === "free" ? "text-success" : "text-warning"
                    }`}
                  >
                    {row.cost === "free" ? "Free" : "Paid"}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                      row.configured
                        ? "bg-success/10 text-success"
                        : "bg-warning/10 text-warning"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        row.configured ? "bg-success" : "bg-warning"
                      }`}
                    />
                    {row.configured ? "Configured" : "Not configured"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        This is a free-first architecture — see{" "}
        <code className="text-xs">docs/cost-and-providers.md</code> for what each integration
        costs, its free alternative, and how to swap providers later.
      </p>

      <OpportunityScoringControls />
      <GooglePlacesControls />
      <EmailAccountsControls />
      <OutreachControls />
      <OutreachTrainingControls />
      <ConversationControls />
      <DemoDataControls />
    </PageShell>
  );
}
