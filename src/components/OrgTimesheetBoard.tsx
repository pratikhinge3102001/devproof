"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Github, Loader2, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { GitHubActivityItem, TimesheetCategory } from "@/app/api/github-sync/route";
import { createClient } from "@/lib/supabase/client";

const CATEGORIES: TimesheetCategory[] = [
  "Feature Dev",
  "Bug Fix",
  "PR Review",
  "KT / Architecture",
];

export interface TimesheetRow {
  id: string;
  title: string;
  summary: string;
  proof_url: string | null;
  created_at: string;
  metadata: {
    category?: TimesheetCategory;
    hours?: number;
    work_date?: string;
  };
  author?: { username: string } | null;
}

interface OrgTimesheetBoardProps {
  orgId: string;
  orgSlug: string;
  userId: string;
  rows: TimesheetRow[];
}

function escapeCsv(val: string | number | null | undefined): string {
  const s = String(val ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function OrgTimesheetBoard({
  orgId,
  orgSlug,
  userId,
  rows,
}: OrgTimesheetBoardProps) {
  const router = useRouter();
  const [category, setCategory] = useState<TimesheetCategory>("Feature Dev");
  const [hours, setHours] = useState("2");
  const [workDate, setWorkDate] = useState("");

  useEffect(() => {
    setWorkDate(new Date().toISOString().slice(0, 10));
  }, []);
  const [summary, setSummary] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalHours = rows.reduce(
    (sum, r) => sum + (Number(r.metadata?.hours) || 0),
    0
  );

  async function importFromGitHub() {
    setSyncing(true);
    setError(null);
    try {
      const res = await fetch("/api/github-sync");
      const data = (await res.json()) as {
        items?: GitHubActivityItem[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "GitHub sync failed.");
      const items = data.items ?? [];
      if (items.length === 0) {
        setError("No recent GitHub commits or PRs found.");
        return;
      }

      const supabase = createClient();
      const payload = items.slice(0, 5).map((item) => ({
        org_id: orgId,
        author_id: userId,
        entry_type: "timesheet" as const,
        title: `${item.category}: ${item.title.slice(0, 120)}`,
        summary: `${item.repo} · ${item.title}`,
        proof_url: item.url,
        metadata: {
          category: item.category,
          hours: item.estimatedHours,
          work_date: item.createdAt.slice(0, 10),
        },
      }));

      const { error: insertErr } = await supabase
        .from("proof_entries")
        .insert(payload);
      if (insertErr) throw insertErr;
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "GitHub import failed.");
    } finally {
      setSyncing(false);
    }
  }

  async function logEntry(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const parsedHours = Math.max(0.25, Math.min(24, Number(hours) || 1));
      const supabase = createClient();
      const { error: insertErr } = await supabase.from("proof_entries").insert({
        org_id: orgId,
        author_id: userId,
        entry_type: "timesheet",
        title: `${category} (${parsedHours}h)`,
        summary: summary.trim(),
        proof_url: proofUrl.trim() || null,
        metadata: {
          category,
          hours: parsedHours,
          work_date: workDate,
        },
      });
      if (insertErr) throw insertErr;
      setSummary("");
      setProofUrl("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log hours.");
    } finally {
      setSaving(false);
    }
  }

  function exportCsv() {
    const header = ["Date", "Engineer", "Category", "Hours", "Summary", "Proof URL"];
    const lines = [
      header.join(","),
      ...rows.map((r) =>
        [
          escapeCsv(r.metadata?.work_date ?? r.created_at.slice(0, 10)),
          escapeCsv(r.author?.username ?? "dev"),
          escapeCsv(r.metadata?.category ?? "Feature Dev"),
          escapeCsv(r.metadata?.hours ?? 0),
          escapeCsv(r.summary),
          escapeCsv(r.proof_url ?? ""),
        ].join(",")
      ),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${orgSlug}-timesheets-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant="outline" className="text-sm">
          Total Logged: {totalHours.toFixed(1)} hrs ({rows.length} entries)
        </Badge>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={syncing}
            onClick={importFromGitHub}
          >
            {syncing ? <Loader2 className="animate-spin" /> : <Github />}
            1-Click GitHub Sync
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={rows.length === 0}
            onClick={exportCsv}
          >
            <Download />
            Export CSV
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Log Timesheet Entry</CardTitle>
          <CardDescription>
            Categorize engineering effort without leaving DevProof.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={logEntry} className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ts-cat">Category</Label>
              <select
                id="ts-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as TimesheetCategory)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ts-hours">Hours</Label>
              <Input
                id="ts-hours"
                type="number"
                step="0.25"
                min="0.25"
                max="24"
                required
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ts-date">Date</Label>
              <Input
                id="ts-date"
                type="date"
                required
                value={workDate}
                onChange={(e) => setWorkDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ts-summary">Work Summary</Label>
              <Input
                id="ts-summary"
                required
                placeholder="Implemented RLS policies for org_members"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ts-url">PR / Commit URL (optional)</Label>
              <Input
                id="ts-url"
                type="url"
                placeholder="https://github.com/org/repo/pull/88"
                value={proofUrl}
                onChange={(e) => setProofUrl(e.target.value)}
              />
            </div>

            {error && (
              <p className="text-xs text-destructive sm:col-span-4">{error}</p>
            )}

            <div className="flex justify-end sm:col-span-4">
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : <Plus />}
                Add Entry
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No timesheet entries logged yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Engineer</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5">Hours</th>
                    <th className="px-4 py-2.5">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono">
                        {r.metadata?.work_date ?? r.created_at.slice(0, 10)}
                      </td>
                      <td className="px-4 py-2.5">
                        @{r.author?.username ?? "dev"}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant="secondary">
                          {r.metadata?.category ?? "Feature Dev"}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 font-mono">
                        {Number(r.metadata?.hours ?? 0).toFixed(1)}h
                      </td>
                      <td className="px-4 py-2.5">
                        {r.proof_url ? (
                          <a
                            href={r.proof_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary hover:underline"
                          >
                            {r.summary}
                          </a>
                        ) : (
                          r.summary
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
