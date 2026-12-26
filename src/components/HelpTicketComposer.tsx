"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LifeBuoy, Loader2, ShieldAlert } from "lucide-react";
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
import { parseStackTags } from "@/lib/blobs";
import { scrubSecrets } from "@/lib/security/scrub";
import { createClient } from "@/lib/supabase/client";
import type { TicketType, TicketUrgency } from "@/types/database";

interface HelpTicketComposerProps {
  orgId: string | null;
  allowedTypes?: TicketType[];
  defaultType?: TicketType;
  heading?: string;
  description?: string;
  isSignedIn: boolean;
}

export function HelpTicketComposer({
  orgId,
  allowedTypes = ["mentorship"],
  defaultType = allowedTypes[0] ?? "mentorship",
  heading = "Open a 3-Field Help Ticket",
  description = "No vague 'pls help' posts. Share a context link, what you tried, and one specific question.",
  isSignedIn,
}: HelpTicketComposerProps) {
  const router = useRouter();
  const [ticketType, setTicketType] = useState<TicketType>(defaultType);
  const [title, setTitle] = useState("");
  const [contextUrl, setContextUrl] = useState("");
  const [whatITried, setWhatITried] = useState("");
  const [specificQuestion, setSpecificQuestion] = useState("");
  const [urgency, setUrgency] = useState<TicketUrgency>("normal");
  const [tagsRaw, setTagsRaw] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isSignedIn) {
      router.push("/login");
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const cleanTitle = scrubSecrets(title.trim()).sanitized;
      const cleanTried = scrubSecrets(whatITried.trim()).sanitized;
      const cleanQuestion = scrubSecrets(specificQuestion.trim()).sanitized;

      let moderationStatus: "approved" | "pending_async" = "approved";

      if (orgId === null) {
        const modRes = await fetch("/api/moderate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: cleanTitle,
            content: `${cleanTried}\n\n${cleanQuestion}`,
            context: "help_ticket",
            targetTable: "help_tickets",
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
            modData.reason ?? `Ticket blocked (${modData.verdict}).`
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

      const { error: insertError } = await supabase.from("help_tickets").insert({
        org_id: orgId,
        author_id: user.id,
        ticket_type: ticketType,
        title: cleanTitle,
        context_url: contextUrl.trim(),
        what_i_tried: cleanTried,
        specific_question: cleanQuestion,
        stack_tags: parseStackTags(tagsRaw),
        urgency,
        moderation_status: moderationStatus,
      });

      if (insertError) throw insertError;

      setTitle("");
      setContextUrl("");
      setWhatITried("");
      setSpecificQuestion("");
      setTagsRaw("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create ticket.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <LifeBuoy className="h-4 w-4 text-primary" />
          {heading}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-3">
          {allowedTypes.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {allowedTypes.map((t) => (
                <Button
                  key={t}
                  type="button"
                  size="sm"
                  variant={ticketType === t ? "default" : "outline"}
                  onClick={() => setTicketType(t)}
                >
                  {t.replace("_", " ")}
                </Button>
              ))}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ticket-title">Ticket Title</Label>
              <Input
                id="ticket-title"
                required
                minLength={6}
                placeholder="e.g. RLS policy blocks insert on child table in Supabase"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ticket-url">1. Context URL (Repo / PR / Sandbox)</Label>
              <Input
                id="ticket-url"
                type="url"
                required
                placeholder="https://github.com/user/repo/blob/main/..."
                value={contextUrl}
                onChange={(e) => setContextUrl(e.target.value)}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ticket-tried">2. What I Tried</Label>
              <Textarea
                id="ticket-tried"
                required
                rows={3}
                placeholder="Commands run, error messages seen, and hypotheses eliminated..."
                value={whatITried}
                onChange={(e) => setWhatITried(e.target.value)}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ticket-question">3. Specific Question</Label>
              <Input
                id="ticket-question"
                required
                placeholder="One concrete question a senior engineer can unblock in 15 mins"
                value={specificQuestion}
                onChange={(e) => setSpecificQuestion(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ticket-tags">Stack Tags</Label>
              <Input
                id="ticket-tags"
                placeholder="react, postgres, auth"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ticket-urgency">Urgency</Label>
              <select
                id="ticket-urgency"
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as TicketUrgency)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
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

          <div className="flex justify-end">
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" />}
              {isSignedIn ? "Submit Ticket" : "Sign in to Submit"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
