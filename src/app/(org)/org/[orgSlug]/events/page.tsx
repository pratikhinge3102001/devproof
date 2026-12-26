import type { Metadata } from "next";
import { CalendarDays } from "lucide-react";
import {
  EventsBoard,
  type EventRegistrationRow,
  type TechEventRow,
} from "@/components/EventsBoard";
import { requireVerifiedOrgAccess } from "@/lib/org-access";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Club Events & Hackathons",
};

export const dynamic = "force-dynamic";

export default async function OrgEventsPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const { org } = await requireVerifiedOrgAccess(orgSlug);

  const supabase = await createClient();
  const { data: rawEvents } = await supabase
    .from("tech_events")
    .select(
      "id, title, description, event_kind, is_intercollege, college_name, max_team_size, prize_pool, event_url, starts_at, ends_at, location_label, stack_tags"
    )
    .eq("org_id", org.id)
    .order("starts_at", { ascending: true })
    .limit(30)
    .returns<TechEventRow[]>();

  const eventIds = (rawEvents ?? []).map((e) => e.id);
  const regsByEvent = new Map<string, EventRegistrationRow[]>();

  if (eventIds.length > 0) {
    const { data: regs } = await supabase
      .from("event_registrations")
      .select("*")
      .in("event_id", eventIds)
      .order("created_at", { ascending: false })
      .returns<EventRegistrationRow[]>();

    for (const r of regs ?? []) {
      const list = regsByEvent.get(r.event_id) ?? [];
      list.push(r);
      regsByEvent.set(r.event_id, list);
    }
  }

  const events: TechEventRow[] = (rawEvents ?? []).map((e) => ({
    ...e,
    registrations: regsByEvent.get(e.id) ?? [],
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <CalendarDays className="h-6 w-6 text-amber-500" />
          {org.name} · Events &amp; Hackathon Organizer
        </h1>
        <p className="text-sm text-muted-foreground">
          Host internal tech sessions or publish intercollege hackathons, track
          registered teams, check in participants, and export CSV rosters.
        </p>
      </div>

      <EventsBoard
        orgId={org.id}
        defaultCollegeName={org.name}
        isSignedIn={true}
        isOrganizer={true}
        events={events}
      />
    </div>
  );
}
