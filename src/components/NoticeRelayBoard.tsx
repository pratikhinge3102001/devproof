"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  EyeOff,
  Loader2,
  Plus,
  Radio,
  ShieldAlert,
  ShieldCheck,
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
import { parseStackTags } from "@/lib/blobs";
import { scrubSecrets } from "@/lib/security/scrub";
import { createClient } from "@/lib/supabase/client";
import type { RoleRelay } from "@/types/database";

interface NoticeRelayBoardProps {
  relays: RoleRelay[];
  currentUser: { id: string; username: string } | null;
}

export function NoticeRelayBoard({ relays, currentUser }: NoticeRelayBoardProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "stealth_signal" | "official_backfill">("all");
  const [showForm, setShowForm] = useState(false);

  const [tier, setTier] = useState<"stealth_signal" | "official_backfill">("stealth_signal");
  const [title, setTitle] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [noticeDays, setNoticeDays] = useState("60");
  const [lwd, setLwd] = useState("");
  const [minLpa, setMinLpa] = useState("20");
  const [maxLpa, setMaxLpa] = useState("32");
  const [tagsRaw, setTagsRaw] = useState("");
  const [summary, setSummary] = useState("");
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible =
    filter === "all"
      ? relays
      : relays.filter((r) => r.relay_type === filter);

  async function postRelay(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      router.push("/login");
      return;
    }

    setPosting(true);
    setError(null);
    try {
      const cleanTitle = scrubSecrets(title.trim()).sanitized;
      const cleanSummary = scrubSecrets(summary.trim()).sanitized;

      const modRes = await fetch("/api/moderate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: cleanTitle,
          content: `Notice period relay (${noticeDays}d): ${cleanSummary}`,
          context: "role_relay",
          targetTable: "role_relays",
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

      const isStealth = tier === "stealth_signal";
      const supabase = createClient();
      const { error: insErr } = await supabase.from("role_relays").insert({
        org_id: null,
        author_id: currentUser.id,
        relay_type: tier,
        title: cleanTitle,
        company_name: isStealth ? null : companyName.trim() || null,
        min_lpa: Number(minLpa) || null,
        max_lpa: Number(maxLpa) || null,
        notice_days: Number(noticeDays) || 60,
        last_working_day: lwd || null,
        stealth_mode: isStealth,
        manager_approved: !isStealth,
        stack_tags: parseStackTags(tagsRaw),
        description_summary: cleanSummary,
        moderation_status:
          modData.moderation_status === "pending_async"
            ? "pending_async"
            : "approved",
      });
      if (insErr) throw insErr;

      setTitle("");
      setCompanyName("");
      setTagsRaw("");
      setSummary("");
      setShowForm(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post relay.");
    } finally {
      setPosting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", "All Signals"],
              ["stealth_signal", "Tier 1 · Stealth Signal"],
              ["official_backfill", "Tier 2 · Official Backfill"],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={filter === key ? "default" : "outline"}
              onClick={() => setFilter(key)}
            >
              {label}
            </Button>
          ))}
        </div>

        <Button size="sm" onClick={() => setShowForm((v) => !v)}>
          <Plus />
          {showForm ? "Close Form" : "Post Notice Relay"}
        </Button>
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

      {showForm && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Create Notice Period Relay</CardTitle>
            <CardDescription>
              Choose Tier 1 (anonymized stealth signal) or Tier 2
              (manager-approved official backfill for faster release).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={postRelay} className="grid gap-3 sm:grid-cols-2">
              <div className="flex gap-2 sm:col-span-2">
                <Button
                  type="button"
                  size="sm"
                  variant={tier === "stealth_signal" ? "default" : "outline"}
                  onClick={() => setTier("stealth_signal")}
                >
                  <EyeOff />
                  Tier 1: Stealth Signal (Anonymous)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={tier === "official_backfill" ? "default" : "outline"}
                  onClick={() => setTier("official_backfill")}
                >
                  <ShieldCheck />
                  Tier 2: Official Backfill (Manager Approved)
                </Button>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="nr-title">Role / Handover Title</Label>
                <Input
                  id="nr-title"
                  required
                  placeholder={
                    tier === "stealth_signal"
                      ? "Senior Backend Engineer (.NET + Postgres) serving 60d notice"
                      : "Official Backfill: Staff Frontend Engineer (Next.js)"
                  }
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              {tier === "official_backfill" && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="nr-company">Company Name</Label>
                  <Input
                    id="nr-company"
                    required
                    placeholder="Acme Engineering"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="nr-days">Notice Days Remaining</Label>
                <Input
                  id="nr-days"
                  type="number"
                  min="0"
                  max="120"
                  required
                  value={noticeDays}
                  onChange={(e) => setNoticeDays(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nr-lwd">Target Last Working Day (LWD)</Label>
                <Input
                  id="nr-lwd"
                  type="date"
                  value={lwd}
                  onChange={(e) => setLwd(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nr-min">Min LPA (₹)</Label>
                <Input
                  id="nr-min"
                  type="number"
                  step="0.5"
                  value={minLpa}
                  onChange={(e) => setMinLpa(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nr-max">Max LPA (₹)</Label>
                <Input
                  id="nr-max"
                  type="number"
                  step="0.5"
                  value={maxLpa}
                  onChange={(e) => setMaxLpa(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="nr-tags">Core Stack Tags</Label>
                <Input
                  id="nr-tags"
                  required
                  placeholder="react, nextjs, dotnet, sql"
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="nr-summary">Handover / Availability Notes</Label>
                <Textarea
                  id="nr-summary"
                  required
                  rows={2}
                  placeholder="Buyout negotiable / Zero-KT packet ready for 2-week transition..."
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                />
              </div>

              <div className="flex justify-end sm:col-span-2">
                <Button type="submit" disabled={posting}>
                  {posting && <Loader2 className="animate-spin" />}
                  Publish Relay Signal
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="space-y-4">
        {visible.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No active Notice Period Relay signals in this tier yet.
            </CardContent>
          </Card>
        ) : (
          visible.map((relay) => (
            <Card key={relay.id}>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {relay.relay_type === "stealth_signal" ? (
                      <Badge variant="secondary" className="gap-1">
                        <EyeOff className="h-3 w-3" />
                        Tier 1 · Stealth Signal (Anonymized)
                      </Badge>
                    ) : (
                      <Badge variant="success" className="gap-1">
                        <CheckCircle2 className="h-3 w-3" />
                        Tier 2 · Official Backfill (Manager Approved)
                      </Badge>
                    )}
                    {relay.notice_days !== null && (
                      <Badge variant="warning">{relay.notice_days}d notice</Badge>
                    )}
                    {relay.min_lpa !== null && relay.max_lpa !== null && (
                      <Badge variant="outline" className="font-mono">
                        ₹{relay.min_lpa}–{relay.max_lpa} LPA
                      </Badge>
                    )}
                  </div>
                  {relay.last_working_day && (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Calendar className="h-3.5 w-3.5" />
                      LWD: {relay.last_working_day}
                    </span>
                  )}
                </div>
                <CardTitle className="pt-1 text-base">
                  {relay.title}
                  {!relay.stealth_mode && relay.company_name
                    ? ` · ${relay.company_name}`
                    : ""}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pb-3">
                <p className="text-sm text-muted-foreground">
                  {relay.description_summary}
                </p>
                {relay.stack_tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {relay.stack_tags.map((t) => (
                      <Badge key={t} variant="outline" className="text-[11px]">
                        #{t}
                      </Badge>
                    ))}
                  </div>
                )}
              </CardContent>
              <CardFooter className="border-t pt-3 text-xs text-muted-foreground">
                <Radio className="mr-1.5 h-3.5 w-3.5 text-primary" />
                {relay.stealth_mode
                  ? "Identity & current employer hidden until mutual opt-in."
                  : "Zero-KT handover pipeline eligible for accelerated release."}
              </CardFooter>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
