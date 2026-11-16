"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CampaignForm } from "./campaign-form";

const ACTIVE_DISCOVERY_STATUSES = new Set([
  "RUNNING",
  "DISCOVERY_STARTED",
  "SEARCHING",
  "COLLECTING_RESULTS",
  "CLEANING_DATA",
  "VALIDATING",
  "SENDING_RESULTS",
]);

const DISCOVERY_STATUS_LABELS: Record<string, string> = {
  RUNNING: "Discovery running",
  DISCOVERY_STARTED: "Discovery running",
  SEARCHING: "Searching",
  COLLECTING_RESULTS: "Collecting results",
  CLEANING_DATA: "Cleaning data",
  VALIDATING: "Validating",
  SENDING_RESULTS: "Sending results",
  COMPLETED: "Discovery complete",
  PARTIAL: "Discovery partial",
  FAILED: "Discovery failed",
};

interface DiscoveryJobRow {
  status: string;
  errorMessage: string | null;
}

interface CampaignRow {
  id: string;
  name: string;
  industry: string;
  location: string;
  status: string;
  targetLeadCount: number;
  isDemo: boolean;
  createdAt: string;
  _count: { leads: number };
  discoveryJobs: DiscoveryJobRow[];
}

export function CampaignsView() {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/campaigns");
    const data = await res.json();
    setCampaigns(data.campaigns ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch on mount
    load();
  }, [load]);

  const hasActiveDiscovery = campaigns.some((c) =>
    ACTIVE_DISCOVERY_STATUSES.has(c.discoveryJobs[0]?.status ?? ""),
  );

  useEffect(() => {
    if (!hasActiveDiscovery) return;
    const interval = setInterval(load, 4000);
    return () => clearInterval(interval);
  }, [hasActiveDiscovery, load]);

  return (
    <div className="flex flex-col gap-6 p-8">
      <div>
        <h1 className="text-xl font-semibold">Campaigns</h1>
        <p className="text-sm text-muted mt-1">
          Create a lead-discovery campaign by industry, location, and size.
        </p>
      </div>

      <CampaignForm onCreated={load} />

      <div className="rounded-lg border border-border bg-surface-raised overflow-hidden overflow-x-auto">
        <table className="w-full text-sm min-w-[900px]">
          <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left font-medium px-4 py-3">Name</th>
              <th className="text-left font-medium px-4 py-3">Industry</th>
              <th className="text-left font-medium px-4 py-3">Location</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
              <th className="text-left font-medium px-4 py-3">Discovery</th>
              <th className="text-left font-medium px-4 py-3">Leads</th>
            </tr>
          </thead>
          <tbody>
            {campaigns.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  No campaigns yet.
                </td>
              </tr>
            )}
            {campaigns.map((c) => (
              <tr key={c.id} className="border-t border-border hover:bg-surface/60">
                <td className="px-4 py-3 font-medium">
                  <Link href={`/leads?campaignId=${c.id}`} className="hover:text-accent">
                    {c.name}
                  </Link>
                  {c.isDemo && (
                    <span className="ml-2 rounded-full bg-warning/10 text-warning text-[10px] px-1.5 py-0.5">
                      DEMO
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-muted">{c.industry}</td>
                <td className="px-4 py-3 text-muted">{c.location}</td>
                <td className="px-4 py-3 text-muted">{c.status}</td>
                <td className="px-4 py-3">
                  {c.discoveryJobs[0] ? (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                        c.discoveryJobs[0].status === "FAILED"
                          ? "bg-danger/10 text-danger"
                          : c.discoveryJobs[0].status === "COMPLETED"
                            ? "bg-success/10 text-success"
                            : ACTIVE_DISCOVERY_STATUSES.has(c.discoveryJobs[0].status)
                              ? "bg-accent/10 text-accent"
                              : "bg-warning/10 text-warning"
                      }`}
                      title={c.discoveryJobs[0].errorMessage ?? undefined}
                    >
                      {DISCOVERY_STATUS_LABELS[c.discoveryJobs[0].status] ?? c.discoveryJobs[0].status}
                    </span>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-muted">
                  {c._count.leads} / {c.targetLeadCount || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
