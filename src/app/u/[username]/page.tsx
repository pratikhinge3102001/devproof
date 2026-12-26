import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  Award,
  Calendar,
  CheckCircle2,
  Github,
  Shield,
  Sparkles,
} from "lucide-react";
import { CodeProofCard, type ProofEntryWithMeta } from "@/components/CodeProofCard";
import { ProfileCardActions } from "@/components/ProfileCardActions";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CAREER_TRACK_LABELS } from "@/lib/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaceContext } from "@/lib/workspace";
import type { Profile } from "@/types/database";

export const dynamic = "force-dynamic";

interface ProfilePageProps {
  params: Promise<{ username: string }>;
}

export async function generateMetadata({
  params,
}: ProfilePageProps): Promise<Metadata> {
  const { username } = await params;
  return {
    title: `@${username} · Proof-of-Work Card`,
  };
}

export default async function UserProfilePage({ params }: ProfilePageProps) {
  const { username } = await params;
  const { profile: viewer } = await getWorkspaceContext();

  if (!isSupabaseConfigured()) {
    return (
      <div className="mx-auto max-w-3xl py-12 text-center text-sm text-muted-foreground">
        Configure Supabase environment variables to view live Proof-of-Work profiles.
      </div>
    );
  }

  const supabase = await createClient();
  const { data: userProfile } = await supabase
    .from("profiles")
    .select("*")
    .eq("username", username)
    .maybeSingle<Profile>();

  if (!userProfile) {
    notFound();
  }

  const [{ data: entries }, { count: resolvedTicketsCount }] = await Promise.all([
    supabase
      .from("proof_entries")
      .select(
        `
        *,
        verifications:proof_verifications(id, user_id, version_tag, note)
      `
      )
      .is("org_id", null)
      .eq("author_id", userProfile.id)
      .eq("moderation_status", "approved")
      .order("karma_count", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(20)
      .returns<ProofEntryWithMeta[]>(),
    supabase
      .from("help_tickets")
      .select("id", { count: "exact", head: true })
      .is("org_id", null)
      .eq("resolved_by", userProfile.id)
      .eq("status", "resolved"),
  ]);

  const publicEntries: ProofEntryWithMeta[] = (entries ?? []).map((e) => ({
    ...e,
    author: {
      username: userProfile.username,
      full_name: userProfile.full_name,
      code_karma: userProfile.code_karma,
    },
  }));

  const totalVerifications = publicEntries.reduce(
    (sum, item) => sum + item.karma_count,
    0
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-2xl">
                  {userProfile.full_name || `@${userProfile.username}`}
                </CardTitle>
                <Badge variant="secondary">
                  {CAREER_TRACK_LABELS[userProfile.career_track]}
                </Badge>
                {userProfile.career_track === "school_coder" && (
                  <Badge variant="warning" className="gap-1">
                    <Shield className="h-3 w-3" />
                    DMs Disabled
                  </Badge>
                )}
              </div>
              <CardDescription className="flex flex-wrap items-center gap-3 text-xs">
                <span>@{userProfile.username}</span>
                {userProfile.github_username && (
                  <a
                    href={`https://github.com/${userProfile.github_username}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    <Github className="h-3.5 w-3.5" />
                    {userProfile.github_username}
                  </a>
                )}
                {userProfile.last_working_day && (
                  <span className="inline-flex items-center gap-1 text-amber-400">
                    <Calendar className="h-3.5 w-3.5" />
                    LWD: {userProfile.last_working_day}
                  </span>
                )}
              </CardDescription>
            </div>

            <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-4 py-2">
              <Sparkles className="h-5 w-5 text-primary" />
              <div>
                <p className="text-xl font-bold leading-none">
                  {userProfile.code_karma}
                </p>
                <p className="text-[11px] text-muted-foreground">Code Karma</p>
              </div>
            </div>
          </div>

          {userProfile.bio && (
            <p className="text-sm text-foreground/90">{userProfile.bio}</p>
          )}

          {userProfile.stack_tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {userProfile.stack_tags.map((tag) => (
                <Badge key={tag} variant="outline">
                  #{tag}
                </Badge>
              ))}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3 pt-2">
            <div className="rounded-md border p-3 text-center">
              <p className="text-lg font-semibold">{publicEntries.length}</p>
              <p className="text-xs text-muted-foreground">Public Proofs</p>
            </div>
            <div className="rounded-md border p-3 text-center">
              <p className="text-lg font-semibold">{totalVerifications}</p>
              <p className="text-xs text-muted-foreground">Peer Sign-Offs</p>
            </div>
            <div className="rounded-md border p-3 text-center">
              <p className="text-lg font-semibold">
                {resolvedTicketsCount ?? 0}
              </p>
              <p className="text-xs text-muted-foreground">Tickets Resolved</p>
            </div>
          </div>

          <ProfileCardActions
            profile={userProfile}
            isOwner={viewer?.id === userProfile.id}
          />
        </CardHeader>
      </Card>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <Award className="h-4 w-4 text-primary" />
          Verified Proof-of-Work ({publicEntries.length})
        </h2>

        {publicEntries.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
              <CheckCircle2 className="h-5 w-5 opacity-50" />
              <p>No public proof entries published yet.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {publicEntries.map((entry) => (
              <CodeProofCard
                key={entry.id}
                entry={entry}
                currentUserId={viewer?.id ?? null}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
