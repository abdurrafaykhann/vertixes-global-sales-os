"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CampaignForm } from "./campaign-form";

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

  return (
    <div className="flex flex-col gap-6 p-8">
      <div>
        <h1 className="text-xl font-semibold">Campaigns</h1>
        <p className="text-sm text-muted mt-1">
          Create a lead-discovery campaign by industry, location, and size.
        </p>
      </div>

      <CampaignForm onCreated={load} />

      <div className="rounded-lg border border-border overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-surface text-muted text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left font-medium px-4 py-3">Name</th>
              <th className="text-left font-medium px-4 py-3">Industry</th>
              <th className="text-left font-medium px-4 py-3">Location</th>
              <th className="text-left font-medium px-4 py-3">Status</th>
              <th className="text-left font-medium px-4 py-3">Leads</th>
            </tr>
          </thead>
          <tbody>
            {campaigns.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted">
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
