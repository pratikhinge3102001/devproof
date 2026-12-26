import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";
import { OrgStandupBoard, type StandupRow } from "@/components/OrgStandupBoard";
import { requireVerifiedOrgAccess } from "@/lib/org-access";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Daily Standups & Blocker Radar",
};

export const dynamic = "force-dynamic";

export default async function OrgStandupsPage({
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
      id, title, summary, body_excerpt, proof_url, created_at, metadata,
      author:profiles!proof_entries_author_id_fkey(username)
    `
    )
    .eq("org_id", org.id)
    .eq("entry_type", "standup")
    .order("created_at", { ascending: false })
    .limit(30);

  const standups: StandupRow[] = (data ?? []).map((r) => ({
    id: r.id as string,
    title: r.title as string,
    summary: r.summary as string,
    body_excerpt: (r.body_excerpt as string | null) ?? null,
    proof_url: (r.proof_url as string | null) ?? null,
    created_at: r.created_at as string,
    metadata: (r.metadata as StandupRow["metadata"]) ?? {},
    author: Array.isArray(r.author)
      ? (r.author[0] as { username: string } | undefined) ?? null
      : (r.author as { username: string } | null),
  }));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <ClipboardList className="h-6 w-6 text-amber-500" />
          {org.name} · Standups &amp; Blocker Radar
        </h1>
        <p className="text-sm text-muted-foreground">
          Async daily check-ins backed by read-only GitHub activity.
        </p>
      </div>

      <OrgStandupBoard orgId={org.id} userId={profile.id} standups={standups} />
    </div>
  );
}
