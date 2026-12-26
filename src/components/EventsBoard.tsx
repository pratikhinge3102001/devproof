"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  Trophy,
  Users,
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatShortDate } from "@/lib/format-date";
import { parseStackTags } from "@/lib/blobs";
import { generateICSContent } from "@/lib/ics";
import { scrubSecrets } from "@/lib/security/scrub";
import { createClient } from "@/lib/supabase/client";
import type { EventKind } from "@/types/database";

const EVENT_KIND_LABELS: Record<EventKind, string> = {
  hackathon: "Hackathon",
  coding_contest: "Coding Contest",
  workshop: "Workshop",
  tech_talk: "Tech Talk",
  club_meetup: "Club Meetup",
};

export interface EventRegistrationRow {
  id: string;
  event_id: string;
  team_name: string;
  college_name: string;
  team_members: string;
  project_repo_url: string | null;
  status: "registered" | "checked_in" | "submitted" | "winner";
  created_at: string;
}

export interface TechEventRow {
  id: string;
  title: string;
  description: string;
  event_kind?: EventKind;
  is_intercollege?: boolean;
  college_name?: string | null;
  max_team_size?: number;
  prize_pool?: string | null;
  event_url: string;
  starts_at: string;
  ends_at: string;
  location_label: string;
  stack_tags: string[];
  registrations?: EventRegistrationRow[];
}

interface EventsBoardProps {
  orgId: string | null;
  defaultIntercollege?: boolean;
  defaultCollegeName?: string;
  isSignedIn: boolean;
  isOrganizer?: boolean;
  registeredEventIds?: string[];
  events: TechEventRow[];
}

export function EventsBoard({
  orgId,
  defaultIntercollege = false,
  defaultCollegeName = "",
  isSignedIn,
  isOrganizer = false,
  registeredEventIds = [],
  events,
}: EventsBoardProps) {
  const router = useRouter();
  const [kindFilter, setKindFilter] = useState<"all" | EventKind>("all");

  // Composer state
  const [title, setTitle] = useState("");
  const [eventKind, setEventKind] = useState<EventKind>(
    defaultIntercollege ? "hackathon" : "workshop"
  );
  const [isIntercollege, setIsIntercollege] = useState(defaultIntercollege);
  const [collegeName, setCollegeName] = useState(defaultCollegeName);
  const [maxTeamSize, setMaxTeamSize] = useState("4");
  const [prizePool, setPrizePool] = useState("");
  const [eventUrl, setEventUrl] = useState("");
  const [locationLabel, setLocationLabel] = useState("Campus Auditorium / Devfolio");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [description, setDescription] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Team Registration state
  const [regOpenId, setRegOpenId] = useState<string | null>(null);
  const [registeredSet, setRegisteredSet] = useState<Set<string>>(
    new Set(registeredEventIds)
  );
  const [teamName, setTeamName] = useState("");
  const [regCollege, setRegCollege] = useState("");
  const [teamMembers, setTeamMembers] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [regBusy, setRegBusy] = useState(false);

  const filteredEvents =
    kindFilter === "all"
      ? events
      : events.filter((e) => (e.event_kind ?? "workshop") === kindFilter);

  function downloadIcs(ev: TechEventRow) {
    const ics = generateICSContent({
      id: ev.id,
      title: ev.title,
      description: ev.description,
      location: ev.location_label,
      url: ev.event_url,
      startsAt: ev.starts_at,
      endsAt: ev.ends_at,
    });
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${ev.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportRegistrationsCsv(ev: TechEventRow) {
    const regs = ev.registrations ?? [];
    const header = ["Team Name", "College", "Members", "Repo URL", "Status"];
    const lines = [
      header.join(","),
      ...regs.map((r) =>
        [r.team_name, r.college_name, r.team_members, r.project_repo_url ?? "", r.status]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${ev.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-teams.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function createEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!isSignedIn) {
      router.push("/login");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const cleanTitle = scrubSecrets(title.trim()).sanitized;
      const cleanDesc = scrubSecrets(description.trim()).sanitized;

      let moderationStatus: "approved" | "pending_async" = "approved";
      if (orgId === null || isIntercollege) {
        const modRes = await fetch("/api/moderate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: cleanTitle,
            content: cleanDesc || cleanTitle,
            context: "event",
            targetTable: "tech_events",
          }),
        });
        const modData = (await modRes.json()) as {
          verdict?: string;
          moderation_status?: string;
          reason?: string;
          error?: string;
        };
        if (!modRes.ok) throw new Error(modData.error ?? "Moderation failed.");
        if (
          modData.verdict === "BLOCK_OFFTOPIC" ||
          modData.verdict === "BLOCK_UNSAFE"
        ) {
          throw new Error(modData.reason ?? `Blocked (${modData.verdict}).`);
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

      const { error: insertErr } = await supabase.from("tech_events").insert({
        org_id: orgId,
        author_id: user.id,
        title: cleanTitle,
        description: cleanDesc,
        event_kind: eventKind,
        is_intercollege: isIntercollege,
        college_name: collegeName.trim() || null,
        max_team_size: Math.max(1, Math.min(10, Number(maxTeamSize) || 4)),
        prize_pool: prizePool.trim() || null,
        event_url: eventUrl.trim(),
        location_label: locationLabel.trim() || "Online",
        starts_at: new Date(startsAt).toISOString(),
        ends_at: new Date(endsAt).toISOString(),
        stack_tags: parseStackTags(tagsRaw),
        moderation_status: moderationStatus,
      });

      if (insertErr) throw insertErr;
      setTitle("");
      setEventUrl("");
      setStartsAt("");
      setEndsAt("");
      setDescription("");
      setPrizePool("");
      setTagsRaw("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to list event.");
    } finally {
      setSaving(false);
    }
  }

  async function submitRegistration(e: React.FormEvent, eventId: string) {
    e.preventDefault();
    if (!isSignedIn) {
      router.push("/login");
      return;
    }

    setRegBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push("/login");
        return;
      }

      const { error: regErr } = await supabase
        .from("event_registrations")
        .insert({
          event_id: eventId,
          user_id: user.id,
          team_name: teamName.trim(),
          college_name: regCollege.trim(),
          team_members: teamMembers.trim(),
          project_repo_url: repoUrl.trim() || null,
          status: "registered",
        });

      if (regErr) throw regErr;

      setRegisteredSet((prev) => new Set(prev).add(eventId));
      setRegOpenId(null);
      setTeamName("");
      setRegCollege("");
      setTeamMembers("");
      setRepoUrl("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setRegBusy(false);
    }
  }

  async function updateRegistrationStatus(
    regId: string,
    nextStatus: EventRegistrationRow["status"]
  ) {
    const supabase = createClient();
    await supabase
      .from("event_registrations")
      .update({ status: nextStatus })
      .eq("id", regId);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant={kindFilter === "all" ? "default" : "outline"}
          onClick={() => setKindFilter("all")}
        >
          All
        </Button>
        {(Object.keys(EVENT_KIND_LABELS) as EventKind[]).map((k) => (
          <Button
            key={k}
            size="sm"
            variant={kindFilter === k ? "default" : "outline"}
            onClick={() => setKindFilter(k)}
          >
            {EVENT_KIND_LABELS[k]}
          </Button>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarDays className="h-4 w-4 text-primary" />
            Host a Technical Club Event or Intercollege Hackathon
          </CardTitle>
          <CardDescription>
            Zero video hosting — link Meet, Zoom, Luma, or Devfolio, manage
            intercollege team registrations, and generate one-click .ics files.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={createEvent} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ev-title">Event / Hackathon Title</Label>
              <Input
                id="ev-title"
                required
                placeholder="HackPune 2026 · 36-Hour Intercollege AI & Systems Hackathon"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-kind">Event Type</Label>
              <select
                id="ev-kind"
                value={eventKind}
                onChange={(e) => setEventKind(e.target.value as EventKind)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                {(Object.keys(EVENT_KIND_LABELS) as EventKind[]).map((k) => (
                  <option key={k} value={k}>
                    {EVENT_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-college">Host College / Club</Label>
              <Input
                id="ev-college"
                placeholder="COEP Tech · ACM Student Chapter"
                value={collegeName}
                onChange={(e) => setCollegeName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-team">Max Team Size</Label>
              <Input
                id="ev-team"
                type="number"
                min="1"
                max="10"
                value={maxTeamSize}
                onChange={(e) => setMaxTeamSize(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-prize">Prize Pool / Perks (optional)</Label>
              <Input
                id="ev-prize"
                placeholder="₹50,000 + Internship Interviews"
                value={prizePool}
                onChange={(e) => setPrizePool(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-url">Registration / Meet / Devfolio URL</Label>
              <Input
                id="ev-url"
                type="url"
                required
                placeholder="https://devfolio.co/... or https://meet.google.com/..."
                value={eventUrl}
                onChange={(e) => setEventUrl(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-loc">Venue / Platform</Label>
              <Input
                id="ev-loc"
                placeholder="Main Auditorium / Hybrid / Google Meet"
                value={locationLabel}
                onChange={(e) => setLocationLabel(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-start">Starts At</Label>
              <Input
                id="ev-start"
                type="datetime-local"
                required
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-end">Ends At</Label>
              <Input
                id="ev-end"
                type="datetime-local"
                required
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ev-desc">Tracks, Rules &amp; Agenda</Label>
              <Textarea
                id="ev-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Problem statements, judging criteria, GitHub submission rules..."
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ev-tags">Tech Stack / Tracks</Label>
              <Input
                id="ev-tags"
                placeholder="ai, web, cybersecurity, robotics"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
              />
            </div>

            <div className="flex items-end pb-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={isIntercollege}
                  onChange={(e) => setIsIntercollege(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Open to Intercollege Participants (list on /campus)
              </label>
            </div>

            {error && (
              <p className="text-xs text-destructive sm:col-span-2">{error}</p>
            )}

            <div className="flex justify-end sm:col-span-2">
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : <Plus />}
                {isSignedIn ? "Publish Event" : "Sign in to Publish"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        {filteredEvents.length === 0 ? (
          <Card className="sm:col-span-2">
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No events match this filter yet.
            </CardContent>
          </Card>
        ) : (
          filteredEvents.map((ev) => {
            const isRegistered = registeredSet.has(ev.id);
            const regs = ev.registrations ?? [];

            return (
              <Card key={ev.id} className="flex flex-col justify-between">
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="default">
                        {EVENT_KIND_LABELS[ev.event_kind ?? "workshop"]}
                      </Badge>
                      {ev.is_intercollege && (
                        <Badge variant="success">Intercollege</Badge>
                      )}
                      {ev.prize_pool && (
                        <Badge variant="warning" className="gap-1">
                          <Trophy className="h-3 w-3" />
                          {ev.prize_pool}
                        </Badge>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {formatShortDate(ev.starts_at)}
                    </span>
                  </div>

                  <CardTitle className="pt-1 text-base">{ev.title}</CardTitle>
                  <CardDescription className="text-xs">
                    {ev.college_name ? `${ev.college_name} · ` : ""}
                    {ev.location_label}
                    {ev.max_team_size
                      ? ` · Up to ${ev.max_team_size} / team`
                      : ""}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-3 pb-3">
                  {ev.description && (
                    <p className="text-xs text-muted-foreground">
                      {ev.description}
                    </p>
                  )}

                  {ev.stack_tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {ev.stack_tags.map((t) => (
                        <Badge key={t} variant="outline" className="text-[11px]">
                          #{t}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {/* Student Team Registration Form */}
                  {regOpenId === ev.id && !isRegistered && (
                    <form
                      onSubmit={(e) => submitRegistration(e, ev.id)}
                      className="space-y-2 rounded-md border bg-muted/30 p-3"
                    >
                      <Input
                        required
                        placeholder="Team Name (or Solo)"
                        value={teamName}
                        onChange={(e) => setTeamName(e.target.value)}
                      />
                      <Input
                        required
                        placeholder="Your College Name"
                        value={regCollege}
                        onChange={(e) => setRegCollege(e.target.value)}
                      />
                      <Input
                        placeholder="Teammate names / GitHub handles"
                        value={teamMembers}
                        onChange={(e) => setTeamMembers(e.target.value)}
                      />
                      <Input
                        type="url"
                        placeholder="GitHub Repo URL (optional — can add later)"
                        value={repoUrl}
                        onChange={(e) => setRepoUrl(e.target.value)}
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setRegOpenId(null)}
                        >
                          Cancel
                        </Button>
                        <Button type="submit" size="sm" disabled={regBusy}>
                          {regBusy && <Loader2 className="animate-spin" />}
                          Confirm Team
                        </Button>
                      </div>
                    </form>
                  )}

                  {/* Organizer Roster */}
                  {isOrganizer && regs.length > 0 && (
                    <div className="space-y-2 rounded-md border bg-muted/20 p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">
                          Registered Teams ({regs.length})
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => exportRegistrationsCsv(ev)}
                        >
                          <Download className="h-3 w-3" />
                          CSV
                        </Button>
                      </div>
                      <ul className="space-y-1.5">
                        {regs.map((r) => (
                          <li
                            key={r.id}
                            className="flex flex-wrap items-center justify-between gap-1 rounded border bg-background/60 px-2 py-1"
                          >
                            <span>
                              <strong>{r.team_name}</strong> ({r.college_name})
                            </span>
                            <select
                              value={r.status}
                              onChange={(e) =>
                                updateRegistrationStatus(
                                  r.id,
                                  e.target.value as EventRegistrationRow["status"]
                                )
                              }
                              className="rounded border bg-background px-1.5 py-0.5 text-[11px]"
                            >
                              <option value="registered">Registered</option>
                              <option value="checked_in">Checked In</option>
                              <option value="submitted">Submitted</option>
                              <option value="winner">Winner 🏆</option>
                            </select>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </CardContent>

                <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => downloadIcs(ev)}
                    >
                      <Download />
                      .ics
                    </Button>
                    <Button asChild size="sm" variant="ghost">
                      <a href={ev.event_url} target="_blank" rel="noreferrer">
                        Link
                        <ExternalLink />
                      </a>
                    </Button>
                  </div>

                  {isRegistered ? (
                    <Badge variant="success" className="gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Team Registered
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() =>
                        isSignedIn
                          ? setRegOpenId((id) => (id === ev.id ? null : ev.id))
                          : router.push("/login")
                      }
                    >
                      <Users />
                      Register Team
                    </Button>
                  )}
                </CardFooter>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
