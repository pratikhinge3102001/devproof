import type { Metadata } from "next";
import Link from "next/link";
import { Award, MessageSquareCode } from "lucide-react";
import { CodeProofCard, type ProofEntryWithMeta } from "@/components/CodeProofCard";
import { ProofEntryComposer } from "@/components/ProofEntryComposer";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaceContext } from "@/lib/workspace";

export const metadata: Metadata = {
  title: "Proof-of-Solution Q&A",
};

export const dynamic = "force-dynamic";

interface QAPageProps {
  searchParams: Promise<{ tag?: string }>;
}

const POPULAR_TAGS = ["nextjs", "react", "typescript", "supabase", "dotnet", "postgres", "system-design"];

export default async function QAPage({ searchParams }: QAPageProps) {
  const { tag } = await searchParams;
  const activeTag = tag?.trim().toLowerCase() || null;
  const { profile } = await getWorkspaceContext();

  let entries: ProofEntryWithMeta[] = [];
  let topDevs: Array<{ username: string; code_karma: number }> = [];

  if (isSupabaseConfigured()) {
    const supabase = await createClient();

    let query = supabase
      .from("proof_entries")
      .select(
        `
        *,
        author:profiles!proof_entries_author_id_fkey(username, full_name, code_karma),
        verifications:proof_verifications(id, user_id, version_tag, note)
      `
      )
      .is("org_id", null)
      .eq("entry_type", "qa_solution")
      .eq("moderation_status", "approved")
      .order("karma_count", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(30);

    if (activeTag) {
      query = query.contains("stack_tags", [activeTag]);
    }

    const [{ data: rows }, { data: leaders }] = await Promise.all([
      query.returns<ProofEntryWithMeta[]>(),
      supabase
        .from("profiles")
        .select("username, code_karma")
        .order("code_karma", { ascending: false })
        .limit(5)
        .returns<Array<{ username: string; code_karma: number }>>(),
    ]);

    entries = rows ?? [];
    topDevs = leaders ?? [];
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <MessageSquareCode className="h-6 w-6 text-primary" />
            Proof-of-Solution Q&amp;A
          </h1>
          <p className="text-sm text-muted-foreground">
            Every answer is backed by a linkable fix and version-tagged{" "}
            <span className="text-foreground">Works on My Machine ✓</span> sign-offs.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Link href="/qa">
          <Badge variant={activeTag === null ? "default" : "outline"}>All</Badge>
        </Link>
        {POPULAR_TAGS.map((t) => (
          <Link key={t} href={`/qa?tag=${encodeURIComponent(t)}`}>
            <Badge variant={activeTag === t ? "default" : "outline"}>#{t}</Badge>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="space-y-6">
          <ProofEntryComposer
            orgId={null}
            allowedTypes={["qa_solution"]}
            defaultType="qa_solution"
            heading="Share a Verified Solution"
            description="Attach a PR, commit, or CodeSandbox link. Earn +10 Code Karma for every peer sign-off."
            isSignedIn={Boolean(profile)}
          />

          <div className="space-y-4">
            {entries.length === 0 ? (
              <Card>
                <CardContent className="py-10 text-center text-sm text-muted-foreground">
                  No verified solutions match this filter yet. Publish the first proof above.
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

        <aside className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Award className="h-4 w-4 text-primary" />
                Top Code Karma
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {topDevs.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Sign off on solutions or resolve tickets to earn Code Karma.
                </p>
              ) : (
                topDevs.map((dev, idx) => (
                  <div
                    key={dev.username}
                    className="flex items-center justify-between"
                  >
                    <Link
                      href={`/u/${dev.username}`}
                      className="truncate hover:underline"
                    >
                      <span className="mr-2 text-xs text-muted-foreground">
                        #{idx + 1}
                      </span>
                      @{dev.username}
                    </Link>
                    <Badge variant="success">{dev.code_karma}</Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
