"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Github, Loader2, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatShortDate } from "@/lib/format-date";
import { scrubSecrets } from "@/lib/security/scrub";
import { createClient } from "@/lib/supabase/client";

export interface StandupRow {
  id: string;
  title: string;
  summary: string;
  body_excerpt: string | null;
  proof_url: string | null;
  created_at: string;
  metadata: {
    yesterday?: string;
    today?: string;
    blockers?: string;
  };
  author?: { username: string } | null;
}

interface OrgStandupBoardProps {
  orgId: string;
  userId: string;
  standups: StandupRow[];
}

export function OrgStandupBoard({
  orgId,
  userId,
  standups,
}: OrgStandupBoardProps) {
  const router = useRouter();
  const [yesterday, setYesterday] = useState("");
  const [today, setToday] = useState("");
  const [blockers, setBlockers] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeBlockers = standups.filter(
    (s) => s.metadata?.blockers && s.metadata.blockers.trim().length > 0
  );

  async function draftFromGitHub() {
    setSyncing(true);
    setError(null);
    try {
      const res = await fetch("/api/github-sync");
      const data = (await res.json()) as {
        standupDraft?: string;
        items?: Array<{ url: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "GitHub sync failed.");
      if (data.standupDraft) {
        setYesterday(data.standupDraft);
      }
      if (data.items?.[0]?.url && !proofUrl) {
        setProofUrl(data.items[0].url);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not fetch GitHub activity.");
    } finally {
      setSyncing(false);
    }
  }

  async function submitStandup(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const cleanYesterday = scrubSecrets(yesterday.trim()).sanitized;
      const cleanToday = scrubSecrets(today.trim()).sanitized;
      const cleanBlockers = scrubSecrets(blockers.trim()).sanitized;
      const dateStr = new Date().toISOString().slice(0, 10);

      const supabase = createClient();
      const { error: insertError } = await supabase.from("proof_entries").insert({
        org_id: orgId,
        author_id: userId,
        entry_type: "standup",
        title: `Standup · ${dateStr}`,
        summary: cleanToday.slice(0, 200) || cleanYesterday.slice(0, 200),
        body_excerpt: `Completed:\n${cleanYesterday}\n\nNext:\n${cleanToday}${
          cleanBlockers ? `\n\nBlockers:\n${cleanBlockers}` : ""
        }`.slice(0, 2300),
        proof_url: proofUrl.trim() || null,
        metadata: {
          yesterday: cleanYesterday,
          today: cleanToday,
          blockers: cleanBlockers,
        },
      });

      if (insertError) throw insertError;
      setYesterday("");
      setToday("");
      setBlockers("");
      setProofUrl("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save standup.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {activeBlockers.length > 0 && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm text-amber-400">
              <AlertTriangle className="h-4 w-4" />
              Blocker Radar ({activeBlockers.length} active)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {activeBlockers.slice(0, 5).map((b) => (
              <div
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/20 bg-background/60 px-3 py-2"
              >
                <span>
                  <strong className="text-foreground">
                    @{b.author?.username ?? "dev"}:
                  </strong>{" "}
                  {b.metadata.blockers}
                </span>
                <span className="text-muted-foreground">
                  {formatShortDate(b.created_at)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Post Daily Standup</CardTitle>
            <CardDescription>
              Auto-populate from read-only GitHub commits &amp; PRs or type manually.
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={syncing}
            onClick={draftFromGitHub}
          >
            {syncing ? <Loader2 className="animate-spin" /> : <Github />}
            Draft from GitHub
          </Button>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitStandup} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="st-yesterday">Completed / Shipped</Label>
              <Textarea
                id="st-yesterday"
                required
                rows={3}
                value={yesterday}
                onChange={(e) => setYesterday(e.target.value)}
                placeholder="- Merged PR #142 fixing auth middleware..."
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="st-today">Up Next Today</Label>
              <Textarea
                id="st-today"
                required
                rows={2}
                value={today}
                onChange={(e) => setToday(e.target.value)}
                placeholder="- Finishing vector index tuning..."
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="st-blockers">Blockers (triggers Blocker Radar)</Label>
                <Input
                  id="st-blockers"
                  value={blockers}
                  onChange={(e) => setBlockers(e.target.value)}
                  placeholder="Optional: waiting on staging DB access..."
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-url">Primary PR / Commit URL</Label>
                <Input
                  id="st-url"
                  type="url"
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder="https://github.com/org/repo/pull/142"
                />
              </div>
            </div>

            {error && <p className="text-xs text-destructive">{error}</p>}

            <div className="flex justify-end">
              <Button type="submit" disabled={submitting}>
                {submitting ? <Loader2 className="animate-spin" /> : <Send />}
                Post Standup
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {standups.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No standups posted yet.
            </CardContent>
          </Card>
        ) : (
          standups.map((s) => (
            <Card key={s.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">
                    @{s.author?.username ?? "dev"} · {s.title}
                  </CardTitle>
                  {s.metadata?.blockers ? (
                    <Badge variant="warning">Blocked</Badge>
                  ) : (
                    <Badge variant="success">On Track</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-muted-foreground">
                <pre className="whitespace-pre-wrap font-sans leading-relaxed">
                  {s.body_excerpt || s.summary}
                </pre>
                {s.proof_url && (
                  <a
                    href={s.proof_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-primary hover:underline"
                  >
                    {s.proof_url}
                  </a>
                )}
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
