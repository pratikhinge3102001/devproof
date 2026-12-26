import type { Metadata } from "next";
import { Lightbulb } from "lucide-react";
import { CodeProofCard, type ProofEntryWithMeta } from "@/components/CodeProofCard";
import { ProofEntryComposer } from "@/components/ProofEntryComposer";
import { Card, CardContent } from "@/components/ui/card";
import { requireVerifiedOrgAccess } from "@/lib/org-access";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Internal TIL Logs",
};

export const dynamic = "force-dynamic";

export default async function OrgTilPage({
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
      *,
      author:profiles!proof_entries_author_id_fkey(username, full_name, code_karma),
      verifications:proof_verifications(id, user_id, version_tag, note)
    `
    )
    .eq("org_id", org.id)
    .eq("entry_type", "til")
    .order("created_at", { ascending: false })
    .limit(40)
    .returns<ProofEntryWithMeta[]>();

  const entries = data ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Lightbulb className="h-6 w-6 text-amber-500" />
          {org.name} · Internal TIL Logs
        </h1>
        <p className="text-sm text-muted-foreground">
          Capture tribal knowledge, gotchas, and micro-fixes before they vanish
          into chat threads.
        </p>
      </div>

      <ProofEntryComposer
        orgId={org.id}
        allowedTypes={["til"]}
        defaultType="til"
        heading="Log a Today-I-Learned (TIL)"
        description="Private to verified members of this org. Promote sanitized fixes to the Public Hub in Phase 4."
        isSignedIn={true}
      />

      <div className="space-y-4">
        {entries.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No internal TILs logged yet.
            </CardContent>
          </Card>
        ) : (
          entries.map((entry) => (
            <CodeProofCard
              key={entry.id}
              entry={entry}
              currentUserId={profile.id}
            />
          ))
        )}
      </div>
    </div>
  );
}
