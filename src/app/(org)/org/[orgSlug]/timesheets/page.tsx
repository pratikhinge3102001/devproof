import type { Metadata } from "next";
import { Clock } from "lucide-react";
import {
  OrgTimesheetBoard,
  type TimesheetRow,
} from "@/components/OrgTimesheetBoard";
import { requireVerifiedOrgAccess } from "@/lib/org-access";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "1-Click Timesheets",
};

export const dynamic = "force-dynamic";

export default async function OrgTimesheetsPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const { org, profile } = await requireVerifiedOrgAccess(orgSlug);

  const supabase = await createClient();
  const { data } = await supabase
    .from("proof_entries")
    .select(
      `
      id, title, summary, proof_url, created_at, metadata,
      author:profiles!proof_entries_author_id_fkey(username)
    `
    )
    .eq("org_id", org.id)
    .eq("entry_type", "timesheet")
    .order("created_at", { ascending: false })
    .limit(100);

  const rows: TimesheetRow[] = (data ?? []).map((r) => ({
    id: r.id as string,
    title: r.title as string,
    summary: r.summary as string,
    proof_url: (r.proof_url as string | null) ?? null,
    created_at: r.created_at as string,
    metadata: (r.metadata as TimesheetRow["metadata"]) ?? {},
    author: Array.isArray(r.author)
      ? (r.author[0] as { username: string } | undefined) ?? null
      : (r.author as { username: string } | null),
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Clock className="h-6 w-6 text-amber-500" />
          {org.name} · 1-Click Timesheets
        </h1>
        <p className="text-sm text-muted-foreground">
          Auto-categorize GitHub commits &amp; PR reviews and export CSV reports.
        </p>
      </div>

      <OrgTimesheetBoard
        orgId={org.id}
        orgSlug={org.slug}
        userId={profile.id}
        rows={rows}
      />
    </div>
  );
}
