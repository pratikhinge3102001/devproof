import type { Metadata } from "next";
import { LifeBuoy } from "lucide-react";
import {
  HelpTicketCard,
  type HelpTicketWithAuthor,
} from "@/components/HelpTicketCard";
import { HelpTicketComposer } from "@/components/HelpTicketComposer";
import { Card, CardContent } from "@/components/ui/card";
import { requireVerifiedOrgAccess } from "@/lib/org-access";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "PR Review & Bug Rescue Queue",
};

export const dynamic = "force-dynamic";

export default async function OrgRescuePage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const { org, profile } = await requireVerifiedOrgAccess(orgSlug);

  const supabase = await createClient();
  const { data } = await supabase
    .from("help_tickets")
    .select(
      `
      *,
      author:profiles!help_tickets_author_id_fkey(username, career_track, code_karma)
    `
    )
    .eq("org_id", org.id)
    .order("created_at", { ascending: false })
    .limit(40)
    .returns<HelpTicketWithAuthor[]>();

  const tickets = data ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <LifeBuoy className="h-6 w-6 text-amber-500" />
          {org.name} · Cross-Project PR &amp; Bug Rescue
        </h1>
        <p className="text-sm text-muted-foreground">
          Request fast cross-team PR reviews, production bug rescues, or 15-min
          unblock micro-bounties.
        </p>
      </div>

      <HelpTicketComposer
        orgId={org.id}
        allowedTypes={["pr_review", "bug_rescue", "unblock"]}
        defaultType="pr_review"
        heading="Open Internal Rescue Ticket"
        description="Link the PR, error trace, or branch URL so teammates can jump in immediately."
        isSignedIn={true}
      />

      <div className="space-y-4">
        {tickets.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              Queue is clear! No open PR reviews or bug rescue tickets.
            </CardContent>
          </Card>
        ) : (
          tickets.map((t) => (
            <HelpTicketCard
              key={t.id}
              ticket={t}
              currentUserId={profile.id}
            />
          ))
        )}
      </div>
    </div>
  );
}
