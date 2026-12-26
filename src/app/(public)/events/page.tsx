import type { Metadata } from "next";
import { CalendarDays } from "lucide-react";
import { EventsBoard, type TechEventRow } from "@/components/EventsBoard";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaceContext } from "@/lib/workspace";

export const metadata: Metadata = {
  title: "Tech Events & Meetups",
};

export const dynamic = "force-dynamic";

export default async function PublicEventsPage() {
  const { profile } = await getWorkspaceContext();
  let events: TechEventRow[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("tech_events")
      .select(
        "id, title, description, event_url, starts_at, ends_at, location_label, stack_tags"
      )
      .is("org_id", null)
      .eq("moderation_status", "approved")
      .order("starts_at", { ascending: true })
      .limit(30)
      .returns<TechEventRow[]>();

    events = data ?? [];
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <CalendarDays className="h-6 w-6 text-primary" />
          Tech Events &amp; Meetups
        </h1>
        <p className="text-sm text-muted-foreground">
          Community workshops, hackathons, and livestreams with one-click{" "}
          <code>.ics</code> calendar downloads.
        </p>
      </div>

      <EventsBoard orgId={null} isSignedIn={Boolean(profile)} events={events} />
    </div>
  );
}
