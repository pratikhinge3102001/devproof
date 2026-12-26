import type { Metadata } from "next";
import { Briefcase } from "lucide-react";
import { JobsBoard } from "@/components/JobsBoard";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaceContext } from "@/lib/workspace";
import type { RoleRelay } from "@/types/database";

export const metadata: Metadata = {
  title: "Transparent LPA Jobs",
};

export const dynamic = "force-dynamic";

export default async function JobsPage() {
  const { profile } = await getWorkspaceContext();
  let jobs: RoleRelay[] = [];
  let appliedJobIds: string[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("role_relays")
      .select("*")
      .is("org_id", null)
      .eq("relay_type", "job")
      .eq("status", "active")
      .eq("moderation_status", "approved")
      .order("created_at", { ascending: false })
      .limit(30)
      .returns<RoleRelay[]>();

    jobs = data ?? [];

    if (profile) {
      const { data: apps } = await supabase
        .from("role_applications")
        .select("relay_id")
        .eq("applicant_id", profile.id);
      appliedJobIds = (apps ?? []).map((a) => a.relay_id as string);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Briefcase className="h-6 w-6 text-primary" />
          Transparent LPA Jobs
        </h1>
        <p className="text-sm text-muted-foreground">
          Upfront ₹ LPA compensation bands and 1-Click HR Proof-of-Work Apply
          backed by your verified Code Karma &amp; PR links.
        </p>
      </div>

      <JobsBoard
        jobs={jobs}
        appliedJobIds={appliedJobIds}
        currentUser={
          profile ? { id: profile.id, username: profile.username } : null
        }
      />
    </div>
  );
}
