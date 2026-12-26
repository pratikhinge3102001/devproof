"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ExternalLink,
  Hand,
  Loader2,
  Shield,
  Sparkles,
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
import { formatShortDate } from "@/lib/format-date";
import { createClient } from "@/lib/supabase/client";
import type { CareerTrack, HelpTicket } from "@/types/database";

export interface HelpTicketWithAuthor extends HelpTicket {
  author?: {
    username: string;
    career_track: CareerTrack;
    code_karma: number;
  } | null;
}

interface HelpTicketCardProps {
  ticket: HelpTicketWithAuthor;
  currentUserId: string | null;
}

const URGENCY_VARIANTS: Record<
  HelpTicket["urgency"],
  "outline" | "secondary" | "warning" | "destructive"
> = {
  low: "outline",
  normal: "secondary",
  high: "warning",
  critical: "destructive",
};

export function HelpTicketCard({ ticket, currentUserId }: HelpTicketCardProps) {
  const router = useRouter();
  const [status, setStatus] = useState(ticket.status);
  const [claimedBy, setClaimedBy] = useState(ticket.claimed_by);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAuthor = currentUserId === ticket.author_id;
  const isClaimer = currentUserId !== null && claimedBy === currentUserId;

  async function updateTicket(patch: Partial<HelpTicket>) {
    if (!currentUserId) {
      router.push("/login");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase
        .from("help_tickets")
        .update(patch)
        .eq("id", ticket.id);

      if (updateError) throw updateError;
      if (patch.status) setStatus(patch.status);
      if ("claimed_by" in patch) setClaimedBy(patch.claimed_by ?? null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update ticket.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-2 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary" className="uppercase">
              {ticket.ticket_type.replace("_", " ")}
            </Badge>
            <Badge variant={URGENCY_VARIANTS[ticket.urgency]}>
              {ticket.urgency}
            </Badge>
            <Badge variant={status === "resolved" ? "success" : "outline"}>
              {status}
            </Badge>
          </div>
          <Badge variant="outline" className="gap-1 text-primary">
            <Sparkles className="h-3 w-3" />+{ticket.karma_bounty} karma
          </Badge>
        </div>

        <CardTitle className="text-base">{ticket.title}</CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2 text-xs">
          {ticket.author ? (
            <Link
              href={`/u/${ticket.author.username}`}
              className="font-medium text-foreground hover:underline"
            >
              @{ticket.author.username}
            </Link>
          ) : (
            <span>@dev</span>
          )}
          {ticket.author?.career_track === "school_coder" && (
            <span className="inline-flex items-center gap-1 text-amber-400">
              <Shield className="h-3 w-3" />
              Public thread only (School Coder safety)
            </span>
          )}
          <span>·</span>
          <span>{formatShortDate(ticket.created_at)}</span>
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3 pb-3 text-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            1. Context Link
          </p>
          <a
            href={ticket.context_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 break-all text-xs text-primary hover:underline"
          >
            {ticket.context_url}
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            2. What I Tried
          </p>
          <p className="whitespace-pre-wrap text-xs text-muted-foreground">
            {ticket.what_i_tried}
          </p>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            3. Specific Question
          </p>
          <p className="whitespace-pre-wrap text-sm font-medium">
            {ticket.specific_question}
          </p>
        </div>

        {ticket.stack_tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {ticket.stack_tags.map((tag) => (
              <Badge key={tag} variant="outline" className="text-[11px]">
                #{tag}
              </Badge>
            ))}
          </div>
        )}

        {error && <p className="text-xs text-destructive">{error}</p>}
      </CardContent>

      <CardFooter className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
        {status === "open" && !isAuthor && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              updateTicket({ status: "claimed", claimed_by: currentUserId })
            }
          >
            {busy ? <Loader2 className="animate-spin" /> : <Hand />}
            Claim Ticket
          </Button>
        )}

        {status === "claimed" && (isClaimer || isAuthor) && (
          <>
            {isClaimer && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => updateTicket({ status: "open", claimed_by: null })}
              >
                Release
              </Button>
            )}
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                updateTicket({
                  status: "resolved",
                  resolved_by: claimedBy ?? currentUserId,
                })
              }
            >
              {busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
              Mark Resolved
            </Button>
          </>
        )}

        {status === "resolved" && (
          <Badge variant="success" className="gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Resolved
          </Badge>
        )}
      </CardFooter>
    </Card>
  );
}
