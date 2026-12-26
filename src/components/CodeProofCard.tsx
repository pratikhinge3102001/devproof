"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ExternalLink,
  GitPullRequest,
  Loader2,
  Sparkles,
  Tag,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatShortDate } from "@/lib/format-date";
import { createClient } from "@/lib/supabase/client";
import type { ProofEntry } from "@/types/database";

export interface ProofEntryWithMeta extends ProofEntry {
  author?: {
    username: string;
    full_name: string | null;
    code_karma: number;
  } | null;
  verifications?: Array<{
    id: string;
    user_id: string;
    version_tag: string | null;
    note: string | null;
  }>;
}

interface CodeProofCardProps {
  entry: ProofEntryWithMeta;
  currentUserId: string | null;
}

export function CodeProofCard({ entry, currentUserId }: CodeProofCardProps) {
  const router = useRouter();
  const alreadyVerified = Boolean(
    currentUserId &&
      entry.verifications?.some((v) => v.user_id === currentUserId)
  );

  const [verified, setVerified] = useState(alreadyVerified);
  const [karmaCount, setKarmaCount] = useState(entry.karma_count);
  const [showSignoffForm, setShowSignoffForm] = useState(false);
  const [versionInput, setVersionInput] = useState(entry.version_tag ?? "");
  const [noteInput, setNoteInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUserId) {
      router.push("/login");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: insertError } = await supabase
        .from("proof_verifications")
        .insert({
          entry_id: entry.id,
          org_id: entry.org_id,
          user_id: currentUserId,
          version_tag: versionInput.trim() || entry.version_tag || null,
          note: noteInput.trim() || null,
        });

      if (insertError) throw insertError;

      setVerified(true);
      setKarmaCount((c) => c + 1);
      setShowSignoffForm(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record sign-off.");
    } finally {
      setSubmitting(false);
    }
  }

  const versionBadges = Array.from(
    new Set(
      [
        entry.version_tag,
        ...(entry.verifications ?? []).map((v) => v.version_tag),
      ].filter((v): v is string => Boolean(v))
    )
  ).slice(0, 4);

  return (
    <Card>
      <CardHeader className="space-y-2 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary" className="uppercase tracking-wide">
              {entry.entry_type.replace("_", " ")}
            </Badge>
            {versionBadges.map((v) => (
              <Badge key={v} variant="outline" className="gap-1 font-mono text-[11px]">
                <Tag className="h-3 w-3" />
                {v}
              </Badge>
            ))}
          </div>
          <Badge variant="success" className="gap-1">
            <CheckCircle2 className="h-3 w-3" />
            {karmaCount} verified
          </Badge>
        </div>

        <CardTitle className="text-base leading-snug">{entry.title}</CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2 text-xs">
          {entry.author ? (
            <Link
              href={`/u/${entry.author.username}`}
              className="font-medium text-foreground hover:underline"
            >
              @{entry.author.username}
            </Link>
          ) : (
            <span>@dev</span>
          )}
          {entry.author && (
            <span className="inline-flex items-center gap-1 text-primary">
              <Sparkles className="h-3 w-3" />
              {entry.author.code_karma} karma
            </span>
          )}
          <span>·</span>
          <span>{formatShortDate(entry.created_at)}</span>
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3 pb-3">
        {entry.summary && (
          <p className="text-sm text-foreground/90">{entry.summary}</p>
        )}
        {entry.body_excerpt && entry.body_excerpt !== entry.summary && (
          <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-3 font-sans text-xs leading-relaxed text-muted-foreground">
            {entry.body_excerpt}
          </pre>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {entry.proof_url && (
            <a
              href={entry.proof_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium text-primary hover:bg-accent"
            >
              <GitPullRequest className="h-3.5 w-3.5" />
              View Proof Link
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          )}
          {entry.external_doc_url && (
            <a
              href={entry.external_doc_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium text-amber-400 hover:bg-accent"
            >
              External Doc
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          )}
        </div>

        {entry.stack_tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {entry.stack_tags.map((tag) => (
              <Badge key={tag} variant="outline" className="text-[11px]">
                #{tag}
              </Badge>
            ))}
          </div>
        )}

        {showSignoffForm && !verified && (
          <form
            onSubmit={handleVerify}
            className="space-y-2 rounded-md border bg-muted/30 p-3"
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                placeholder="Version tested (e.g. next@15.2)"
                value={versionInput}
                onChange={(e) => setVersionInput(e.target.value)}
              />
              <Input
                placeholder="Optional note (e.g. verified on Windows 11)"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
              />
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowSignoffForm(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting && <Loader2 className="animate-spin" />}
                Confirm Sign-Off
              </Button>
            </div>
          </form>
        )}
      </CardContent>

      <CardFooter className="flex items-center justify-between border-t pt-3">
        <span className="text-xs text-muted-foreground">
          {entry.body_storage_path ? "Full Markdown in Storage" : "Inline proof"}
        </span>
        {verified ? (
          <Badge variant="success" className="gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Works on My Machine ✓
          </Badge>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              currentUserId
                ? setShowSignoffForm((v) => !v)
                : router.push("/login")
            }
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
            Works on My Machine ✓
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
