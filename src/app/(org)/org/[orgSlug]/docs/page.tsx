import type { Metadata } from "next";
import { BookOpen, Lock } from "lucide-react";
import { CodeProofCard, type ProofEntryWithMeta } from "@/components/CodeProofCard";
import { OrgDocSearchBar } from "@/components/OrgDocSearchBar";
import { ProofEntryComposer } from "@/components/ProofEntryComposer";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { requireVerifiedOrgAccess } from "@/lib/org-access";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Zero-Migration Docs Hub",
};

export const dynamic = "force-dynamic";

export default async function OrgDocsPage({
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
    .in("entry_type", ["doc", "external_doc", "blueprint"])
    .order("created_at", { ascending: false })
    .limit(30)
    .returns<ProofEntryWithMeta[]>();

  const docs = data ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <BookOpen className="h-6 w-6 text-amber-500" />
            {org.name} · Zero-Migration Docs Hub
          </h1>
          <p className="text-sm text-muted-foreground">
            Index native Markdown docs alongside external Google Drive, Notion,
            and GitHub docs without migrating existing tools.
          </p>
        </div>
        <Badge variant="warning" className="gap-1">
          <Lock className="h-3 w-3" />
          Private Org Pod
        </Badge>
      </div>

      <OrgDocSearchBar orgId={org.id} />

      <ProofEntryComposer
        orgId={org.id}
        allowedTypes={["doc", "external_doc", "blueprint"]}
        defaultType="doc"
        heading="Add Native or External Reference Doc"
        description="Store architecture notes natively or index an external Drive/Notion/GitHub URL."
        isSignedIn={true}
      />

      <div className="space-y-4">
        {docs.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No internal docs indexed yet for {org.name}.
            </CardContent>
          </Card>
        ) : (
          docs.map((doc) => (
            <CodeProofCard
              key={doc.id}
              entry={doc}
              currentUserId={profile.id}
            />
          ))
        )}
      </div>
    </div>
  );
}
