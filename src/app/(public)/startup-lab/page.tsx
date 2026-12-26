import type { Metadata } from "next";
import { Rocket } from "lucide-react";
import { CodeProofCard, type ProofEntryWithMeta } from "@/components/CodeProofCard";
import { ProofEntryComposer } from "@/components/ProofEntryComposer";
import { Card, CardContent } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaceContext } from "@/lib/workspace";

export const metadata: Metadata = {
  title: "Startup Lab",
};

export const dynamic = "force-dynamic";

export default async function StartupLabPage() {
  const { profile } = await getWorkspaceContext();
  let entries: ProofEntryWithMeta[] = [];

  if (isSupabaseConfigured()) {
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
      .is("org_id", null)
      .in("entry_type", ["blueprint", "autopsy"])
      .eq("moderation_status", "approved")
      .order("created_at", { ascending: false })
      .limit(30)
      .returns<ProofEntryWithMeta[]>();

    entries = data ?? [];
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Rocket className="h-6 w-6 text-primary" />
          Startup Lab &amp; Architecture Autopsies
        </h1>
        <p className="text-sm text-muted-foreground">
          Living feature blueprints, scaling trade-offs, and honest postmortems
          from builders and founders.
        </p>
      </div>

      <ProofEntryComposer
        orgId={null}
        allowedTypes={["blueprint", "autopsy"]}
        defaultType="blueprint"
        heading="Publish a Blueprint or Architecture Autopsy"
        description="Share real bottlenecks, latency numbers, or architecture diagrams — no hype decks."
        isSignedIn={Boolean(profile)}
      />

      <div className="space-y-4">
        {entries.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No blueprints or autopsies yet. Share your first architecture breakdown above.
            </CardContent>
          </Card>
        ) : (
          entries.map((entry) => (
            <CodeProofCard
              key={entry.id}
              entry={entry}
              currentUserId={profile?.id ?? null}
            />
          ))
        )}
      </div>
    </div>
  );
}
