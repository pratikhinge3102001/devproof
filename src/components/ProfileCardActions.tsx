"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { parseStackTags } from "@/lib/blobs";
import { CAREER_TRACK_LABELS } from "@/lib/navigation";
import { createClient } from "@/lib/supabase/client";
import type { CareerTrack, Profile } from "@/types/database";

interface ProfileCardActionsProps {
  profile: Profile;
  isOwner: boolean;
}

export function ProfileCardActions({ profile, isOwner }: ProfileCardActionsProps) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [careerTrack, setCareerTrack] = useState<CareerTrack>(
    profile.career_track
  );
  const [bio, setBio] = useState(profile.bio ?? "");
  const [tagsRaw, setTagsRaw] = useState(profile.stack_tags.join(", "));
  const [lastWorkingDay, setLastWorkingDay] = useState(
    profile.last_working_day ?? ""
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function copyShareUrl() {
    const url = `${window.location.origin}/u/${profile.username}`;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase
        .from("profiles")
        .update({
          career_track: careerTrack,
          bio: bio.trim() || null,
          stack_tags: parseStackTags(tagsRaw),
          last_working_day: lastWorkingDay || null,
          dms_enabled: careerTrack === "school_coder" ? false : profile.dms_enabled,
        })
        .eq("id", profile.id);

      if (updateError) throw updateError;
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={copyShareUrl}>
          {copied ? <Check className="text-primary" /> : <Copy />}
          {copied ? "Copied Profile Link" : "Copy Proof Card Link"}
        </Button>
        {isOwner && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setEditing((v) => !v)}
          >
            <Pencil />
            {editing ? "Close Editor" : "Edit Track & Bio"}
          </Button>
        )}
      </div>

      {isOwner && editing && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Update Your DevProof Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveProfile} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="career-track">Career Track</Label>
                  <select
                    id="career-track"
                    value={careerTrack}
                    onChange={(e) =>
                      setCareerTrack(e.target.value as CareerTrack)
                    }
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  >
                    {(Object.keys(CAREER_TRACK_LABELS) as CareerTrack[]).map(
                      (track) => (
                        <option key={track} value={track}>
                          {CAREER_TRACK_LABELS[track]}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="lwd">Last Working Day (optional)</Label>
                  <Input
                    id="lwd"
                    type="date"
                    value={lastWorkingDay}
                    onChange={(e) => setLastWorkingDay(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="profile-bio">Bio</Label>
                <Textarea
                  id="profile-bio"
                  rows={2}
                  maxLength={320}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="What you build, systems you debug, and stacks you ship in..."
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="profile-tags">Stack Tags</Label>
                <Input
                  id="profile-tags"
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                  placeholder="typescript, nextjs, dotnet, postgres"
                />
              </div>

              {error && <p className="text-xs text-destructive">{error}</p>}

              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={saving}>
                  {saving && <Loader2 className="animate-spin" />}
                  Save Changes
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
