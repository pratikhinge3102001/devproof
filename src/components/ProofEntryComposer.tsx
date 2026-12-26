"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShieldAlert, ShieldCheck, Sparkles } from "lucide-react";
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
import { offloadMarkdownIfNeeded, parseStackTags } from "@/lib/blobs";
import { scrubSecrets } from "@/lib/security/scrub";
import { createClient } from "@/lib/supabase/client";
import type { ProofEntryType } from "@/types/database";

const ENTRY_TYPE_LABELS: Record<ProofEntryType, string> = {
  qa_solution: "Proof-of-Solution Q&A",
  til: "TIL Log",
  blueprint: "Living Feature Blueprint",
  doc: "Internal Doc",
  external_doc: "External Reference Doc",
  standup: "Daily Standup",
  timesheet: "Timesheet",
  autopsy: "Architecture Autopsy",
};

interface ProofEntryComposerProps {
  orgId: string | null;
  allowedTypes?: ProofEntryType[];
  defaultType?: ProofEntryType;
  heading?: string;
  description?: string;
  isSignedIn: boolean;
  onCreated?: () => void;
}

export function ProofEntryComposer({
  orgId,
  allowedTypes = ["qa_solution"],
  defaultType = allowedTypes[0] ?? "qa_solution",
  heading = "Publish Proof Entry",
  description = "Back your solution with a GitHub PR, commit, or CodeSandbox link. Secrets are scrubbed automatically.",
  isSignedIn,
  onCreated,
}: ProofEntryComposerProps) {
  const router = useRouter();
  const [entryType, setEntryType] = useState<ProofEntryType>(defaultType);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [externalDocUrl, setExternalDocUrl] = useState("");
  const [versionTag, setVersionTag] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isSignedIn) {
      router.push("/login");
      return;
    }

    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      const scrubbedTitle = scrubSecrets(title.trim());
      const scrubbedSummary = scrubSecrets(summary.trim());
      const scrubbedBody = scrubSecrets(body.trim());
      const totalRedacted =
        scrubbedTitle.redactedCount +
        scrubbedSummary.redactedCount +
        scrubbedBody.redactedCount;

      let moderationStatus: "approved" | "pending_async" = "approved";

      // Public Hub posts pass through the 3-stage AI Pure-Tech Gatekeeper
      if (orgId === null) {
        const modRes = await fetch("/api/moderate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: scrubbedTitle.sanitized,
            content: `${scrubbedSummary.sanitized}\n\n${scrubbedBody.sanitized}`,
            context: entryType === "til" ? "til" : "qa_solution",
            targetTable: "proof_entries",
          }),
        });

        const modData = (await modRes.json()) as {
          verdict?: string;
          moderation_status?: string;
          reason?: string;
          error?: string;
        };

        if (!modRes.ok) {
          throw new Error(modData.error ?? "Moderation check failed.");
        }

        if (
          modData.verdict === "BLOCK_OFFTOPIC" ||
          modData.verdict === "BLOCK_UNSAFE"
        ) {
          throw new Error(
            modData.reason ??
              `Post blocked by Pure-Tech Gatekeeper (${modData.verdict}).`
          );
        }

        if (modData.moderation_status === "pending_async") {
          moderationStatus = "pending_async";
        }
      }

      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push("/login");
        return;
      }

      const { bodyExcerpt, bodyStoragePath } = await offloadMarkdownIfNeeded(
        supabase,
        scrubbedBody.sanitized,
        { orgId, userId: user.id }
      );

      const stackTags = parseStackTags(tagsRaw);

      const { error: insertError } = await supabase.from("proof_entries").insert({
        org_id: orgId,
        author_id: user.id,
        entry_type: entryType,
        title: scrubbedTitle.sanitized,
        summary:
          scrubbedSummary.sanitized ||
          scrubbedBody.sanitized.slice(0, 180),
        body_excerpt: bodyExcerpt || null,
        body_storage_path: bodyStoragePath,
        proof_url: proofUrl.trim() || null,
        external_doc_url:
          entryType === "external_doc" ? externalDocUrl.trim() || null : null,
        stack_tags: stackTags,
        version_tag: versionTag.trim() || null,
        moderation_status: moderationStatus,
      });

      if (insertError) throw insertError;

      setTitle("");
      setSummary("");
      setBody("");
      setProofUrl("");
      setExternalDocUrl("");
      setVersionTag("");
      setTagsRaw("");

      const notes: string[] = ["Published."];
      if (totalRedacted > 0) {
        notes.push(`${totalRedacted} secret pattern(s) scrubbed automatically.`);
      }
      if (moderationStatus === "pending_async") {
        notes.push("Queued for async moderation.");
      }
      if (bodyStoragePath) {
        notes.push("Long body offloaded to Storage.");
      }
      setNotice(notes.join(" "));
      onCreated?.();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to publish entry.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Sparkles className="h-4 w-4 text-primary" />
          {heading}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {allowedTypes.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {allowedTypes.map((t) => (
                <Button
                  key={t}
                  type="button"
                  size="sm"
                  variant={entryType === t ? "default" : "outline"}
                  onClick={() => setEntryType(t)}
                >
                  {ENTRY_TYPE_LABELS[t]}
                </Button>
              ))}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="proof-title">Title</Label>
              <Input
                id="proof-title"
                required
                minLength={6}
                maxLength={180}
                placeholder="e.g. Fix Next.js 15 hydration mismatch with Supabase SSR cookies"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="proof-url">
                Proof URL (GitHub PR / Commit / CodeSandbox)
              </Label>
              <Input
                id="proof-url"
                type="url"
                placeholder="https://github.com/org/repo/pull/42"
                value={proofUrl}
                onChange={(e) => setProofUrl(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="version-tag">Verified Version Tag</Label>
              <Input
                id="version-tag"
                placeholder="e.g. next@15.2 · node@22"
                value={versionTag}
                onChange={(e) => setVersionTag(e.target.value)}
              />
            </div>

            {entryType === "external_doc" && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="external-doc-url">External Doc URL (Drive / Notion / GitHub)</Label>
                <Input
                  id="external-doc-url"
                  type="url"
                  required
                  placeholder="https://docs.google.com/document/d/..."
                  value={externalDocUrl}
                  onChange={(e) => setExternalDocUrl(e.target.value)}
                />
              </div>
            )}

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="proof-summary">One-line Summary</Label>
              <Input
                id="proof-summary"
                maxLength={280}
                placeholder="Root cause and verified fix in one sentence"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="proof-body">Solution Notes (Markdown)</Label>
              <Textarea
                id="proof-body"
                required
                rows={4}
                placeholder="Explain the reproducible fix, benchmark numbers, or architecture trade-offs..."
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="proof-tags">Stack Tags (comma-separated)</Label>
              <Input
                id="proof-tags"
                placeholder="nextjs, supabase, postgres, typescript"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {orgId === null
                ? "Pure-Tech AI Gatekeeper active"
                : "Private Org Pod · Isolated by RLS"}
            </span>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" />}
              {isSignedIn ? "Publish Proof" : "Sign in to Publish"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
