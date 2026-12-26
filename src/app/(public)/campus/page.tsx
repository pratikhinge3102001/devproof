import type { Metadata } from "next";
import Link from "next/link";
import { GraduationCap, Plus, Trophy } from "lucide-react";
import { EventsBoard, type TechEventRow } from "@/components/EventsBoard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaceContext } from "@/lib/workspace";

export const metadata: Metadata = {
  title: "Intercollege Clubs & Hackathons",
};

export const dynamic = "force-dynamic";

export default async function CampusHubPage() {
  const { profile } = await getWorkspaceContext();
  let events: TechEventRow[] = [];
  let registeredEventIds: string[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("tech_events")
      .select(
        "id, title, description, event_kind, is_intercollege, college_name, max_team_size, prize_pool, event_url, starts_at, ends_at, location_label, stack_tags"
      )
      .or("is_intercollege.eq.true,org_id.is.null")
      .eq("moderation_status", "approved")
      .order("starts_at", { ascending: true })
      .limit(40)
      .returns<TechEventRow[]>();

    events = data ?? [];

    if (profile) {
      const { data: regs } = await supabase
        .from("event_registrations")
        .select("event_id")
        .eq("user_id", profile.id);
      registeredEventIds = (regs ?? []).map((r) => r.event_id as string);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Trophy className="h-6 w-6 text-primary" />
            Intercollege Clubs &amp; Hackathons
          </h1>
          <p className="text-sm text-muted-foreground">
            Discover intercollege hackathons, coding contests, and technical
            club workshops — register teams in one click or launch your own
            campus club workspace.
          </p>
        </div>
        <Button asChild size="sm">
          <Link href="/org/join">
            <Plus />
            Create Club / Intercollege Council
          </Link>
        </Button>
      </div>

      <Card className="border-primary/30 bg-primary/5">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <GraduationCap className="h-4 w-4 text-primary" />
            For College Technical Clubs &amp; Hackathon Councils
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <p>
            Create a verified <strong>College Tech Club</strong> or{" "}
            <strong>Intercollege Council</strong> to manage club docs, standups,
            hackathon team rosters, check-ins, and CSV exports in one place.
          </p>
          <div className="flex gap-1.5">
            <Badge variant="outline">Team Check-in</Badge>
            <Badge variant="outline">CSV Export</Badge>
            <Badge variant="outline">One-Click .ics</Badge>
          </div>
        </CardContent>
      </Card>

      <EventsBoard
        orgId={null}
        defaultIntercollege={true}
        isSignedIn={Boolean(profile)}
        registeredEventIds={registeredEventIds}
        events={events}
      />
    </div>
  );
}
