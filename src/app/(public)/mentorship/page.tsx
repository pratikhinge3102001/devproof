import type { Metadata } from "next";
import Link from "next/link";
import { GraduationCap } from "lucide-react";
import {
  HelpTicketCard,
  type HelpTicketWithAuthor,
} from "@/components/HelpTicketCard";
import { HelpTicketComposer } from "@/components/HelpTicketComposer";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaceContext } from "@/lib/workspace";

export const metadata: Metadata = {
  title: "Student Guidance Tickets",
};

export const dynamic = "force-dynamic";

interface MentorshipPageProps {
  searchParams: Promise<{ status?: string }>;
}

const STATUS_FILTERS = ["all", "open", "claimed", "resolved"] as const;

export default async function MentorshipPage({
  searchParams,
}: MentorshipPageProps) {
  const { status } = await searchParams;
  const activeStatus =
    status && ["open", "claimed", "resolved"].includes(status) ? status : "all";
  const { profile } = await getWorkspaceContext();

  let tickets: HelpTicketWithAuthor[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    let query = supabase
      .from("help_tickets")
      .select(
        `
        *,
        author:profiles!help_tickets_author_id_fkey(username, career_track, code_karma)
      `
      )
      .is("org_id", null)
      .in("ticket_type", ["mentorship", "unblock"])
      .eq("moderation_status", "approved")
      .order("created_at", { ascending: false })
      .limit(30);

    if (activeStatus !== "all") {
      query = query.eq("status", activeStatus);
    }

    const { data } = await query.returns<HelpTicketWithAuthor[]>();
    tickets = data ?? [];
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <GraduationCap className="h-6 w-6 text-primary" />
          Student-to-Senior Guidance
        </h1>
        <p className="text-sm text-muted-foreground">
          Structured 3-field tickets so seniors can unblock you in 15 minutes.
          Unsolicited DMs are disabled for School Coder accounts.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {STATUS_FILTERS.map((s) => (
          <Link key={s} href={s === "all" ? "/mentorship" : `/mentorship?status=${s}`}>
            <Badge
              variant={activeStatus === s ? "default" : "outline"}
              className="capitalize"
            >
              {s}
            </Badge>
          </Link>
        ))}
      </div>

      <HelpTicketComposer
        orgId={null}
        allowedTypes={["mentorship", "unblock"]}
        defaultType="mentorship"
        heading="Request Senior Guidance"
        description="Provide a reproducible link, what you already tried, and one concrete question."
        isSignedIn={Boolean(profile)}
      />

      <div className="space-y-4">
        {tickets.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No guidance tickets in this view yet.
            </CardContent>
          </Card>
        ) : (
          tickets.map((ticket) => (
            <HelpTicketCard
              key={ticket.id}
              ticket={ticket}
              currentUserId={profile?.id ?? null}
            />
          ))
        )}
      </div>
    </div>
  );
}
