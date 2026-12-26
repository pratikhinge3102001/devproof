"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
  ShieldAlert,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatShortDate } from "@/lib/format-date";
import { parseStackTags } from "@/lib/blobs";
import { scrubSecrets } from "@/lib/security/scrub";
import { createClient } from "@/lib/supabase/client";
import type { RoleRelay } from "@/types/database";

interface ProofPacketPreview {
  username: string;
  code_karma: number;
  stack_match_pct: number;
  executive_summary: string;
  matched_tags: string[];
}

interface JobsBoardProps {
  jobs: RoleRelay[];
  appliedJobIds: string[];
  currentUser: { id: string; username: string } | null;
}

export function JobsBoard({
  jobs,
  appliedJobIds: initialApplied,
  currentUser,
}: JobsBoardProps) {
  const router = useRouter();
  const [applied, setApplied] = useState<Set<string>>(new Set(initialApplied));
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [packetPreview, setPacketPreview] = useState<{
    jobTitle: string;
    packet: ProofPacketPreview;
  } | null>(null);

  // Composer state
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [location, setLocation] = useState("Bengaluru / Remote");
  const [remotePolicy, setRemotePolicy] = useState<"remote" | "hybrid" | "onsite">("hybrid");
  const [minLpa, setMinLpa] = useState("18");
  const [maxLpa, setMaxLpa] = useState("30");
  const [tagsRaw, setTagsRaw] = useState("");
  const [applyUrl, setApplyUrl] = useState("");
  const [summary, setSummary] = useState("");
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function postJob(e: React.FormEvent) {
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
      const minVal = Number(minLpa);
      const maxVal = Number(maxLpa);
      if (Number.isNaN(minVal) || Number.isNaN(maxVal) || maxVal < minVal) {
        throw new Error("Max LPA must be greater than or equal to Min LPA.");
      }

      const modRes = await fetch("/api/moderate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: cleanTitle,
          content: `${companyName} · ${minVal}-${maxVal} LPA · ${cleanSummary}`,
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

      const supabase = createClient();
      const { error: insErr } = await supabase.from("role_relays").insert({
        org_id: null,
        author_id: currentUser.id,
        relay_type: "job",
        title: cleanTitle,
        company_name: companyName.trim(),
        location: location.trim() || null,
        remote_policy: remotePolicy,
        min_lpa: minVal,
        max_lpa: maxVal,
        stack_tags: parseStackTags(tagsRaw),
        apply_url: applyUrl.trim() || null,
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
      setApplyUrl("");
      setSummary("");
      setShowForm(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post job.");
    } finally {
      setPosting(false);
    }
  }

  async function applyWithProofOfWork(job: RoleRelay) {
    if (!currentUser) {
      router.push("/login");
      return;
    }

    setApplyingId(job.id);
    setError(null);
    try {
      const res = await fetch("/api/ai-synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "proof_packet",
          username: currentUser.username,
          targetStackTags: job.stack_tags,
          roleTitle: job.title,
        }),
      });
      const data = (await res.json()) as {
        packet?: ProofPacketPreview;
        error?: string;
      };
      if (!res.ok || !data.packet) {
        throw new Error(data.error ?? "Failed to build Proof-of-Work packet.");
      }

      const supabase = createClient();
      const { error: appErr } = await supabase.from("role_applications").insert({
        relay_id: job.id,
        applicant_id: currentUser.id,
        proof_packet_json: data.packet,
        stack_match_pct: data.packet.stack_match_pct,
        status: "submitted",
      });
      if (appErr && !appErr.message.includes("duplicate")) {
        throw appErr;
      }

      setApplied((prev) => new Set(prev).add(job.id));
      setPacketPreview({ jobTitle: job.title, packet: data.packet });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Application failed.");
    } finally {
      setApplyingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setShowForm((v) => !v)}>
          <Plus />
          {showForm ? "Close Form" : "Post Transparent LPA Job"}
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

      {packetPreview && (
        <Card className="border-emerald-500/40 bg-emerald-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center justify-between text-sm text-emerald-400">
              <span>
                1-Click Proof-of-Work Packet Sent · {packetPreview.jobTitle}
              </span>
              <Badge variant="success">
                {packetPreview.packet.stack_match_pct}% Stack Match
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <p>{packetPreview.packet.executive_summary}</p>
            <p className="text-muted-foreground">
              Code Karma: <strong>{packetPreview.packet.code_karma}</strong> ·
              Matched stack:{" "}
              {packetPreview.packet.matched_tags.join(", ") || "General"}
            </p>
          </CardContent>
        </Card>
      )}

      {showForm && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Post a Transparent LPA Role</CardTitle>
            <CardDescription>
              Salary band in ₹ LPA is mandatory. No &quot;competitive salary&quot;
              listings.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={postJob} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="job-title">Role Title</Label>
                <Input
                  id="job-title"
                  required
                  placeholder="Senior Full-Stack Engineer (Next.js + Postgres)"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-company">Company</Label>
                <Input
                  id="job-company"
                  required
                  placeholder="Acme Labs"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-min">Min LPA (₹)</Label>
                <Input
                  id="job-min"
                  type="number"
                  step="0.5"
                  min="1"
                  required
                  value={minLpa}
                  onChange={(e) => setMinLpa(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-max">Max LPA (₹)</Label>
                <Input
                  id="job-max"
                  type="number"
                  step="0.5"
                  min="1"
                  required
                  value={maxLpa}
                  onChange={(e) => setMaxLpa(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-loc">Location</Label>
                <Input
                  id="job-loc"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-remote">Work Mode</Label>
                <select
                  id="job-remote"
                  value={remotePolicy}
                  onChange={(e) =>
                    setRemotePolicy(
                      e.target.value as "remote" | "hybrid" | "onsite"
                    )
                  }
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="onsite">Onsite</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-tags">Stack Tags</Label>
                <Input
                  id="job-tags"
                  required
                  placeholder="typescript, nextjs, supabase, postgres"
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-url">External Apply URL (optional)</Label>
                <Input
                  id="job-url"
                  type="url"
                  placeholder="https://company.com/careers/123"
                  value={applyUrl}
                  onChange={(e) => setApplyUrl(e.target.value)}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="job-desc">Engineering Scope</Label>
                <Textarea
                  id="job-desc"
                  required
                  rows={3}
                  placeholder="Key systems you will own, team size, and interview rounds..."
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                />
              </div>
              <div className="flex justify-end sm:col-span-2">
                <Button type="submit" disabled={posting}>
                  {posting && <Loader2 className="animate-spin" />}
                  Publish Transparent Role
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="space-y-4">
        {jobs.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No transparent LPA roles posted yet.
            </CardContent>
          </Card>
        ) : (
          jobs.map((job) => {
            const hasApplied = applied.has(job.id);
            return (
              <Card key={job.id}>
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="success" className="font-mono text-xs">
                        ₹{job.min_lpa ?? "?"}–{job.max_lpa ?? "?"} LPA
                      </Badge>
                      {job.remote_policy && (
                        <Badge variant="secondary" className="capitalize">
                          {job.remote_policy}
                        </Badge>
                      )}
                      {job.location && (
                        <span className="text-xs text-muted-foreground">
                          {job.location}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {formatShortDate(job.created_at)}
                    </span>
                  </div>
                  <CardTitle className="pt-1 text-base">
                    {job.title}
                    {job.company_name ? ` · ${job.company_name}` : ""}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 pb-3">
                  <p className="text-sm text-muted-foreground">
                    {job.description_summary}
                  </p>
                  {job.stack_tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {job.stack_tags.map((tag) => (
                        <Badge key={tag} variant="outline" className="text-[11px]">
                          #{tag}
                        </Badge>
                      ))}
                    </div>
                  )}
                </CardContent>
                <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  {job.apply_url ? (
                    <a
                      href={job.apply_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                    >
                      Company Career Link
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Briefcase className="h-3 w-3" />
                      Direct Proof-of-Work Apply
                    </span>
                  )}

                  {hasApplied ? (
                    <Badge variant="success" className="gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Proof Packet Sent
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      disabled={applyingId === job.id}
                      onClick={() => applyWithProofOfWork(job)}
                    >
                      {applyingId === job.id ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <Sparkles />
                      )}
                      1-Click Proof-of-Work Apply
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
