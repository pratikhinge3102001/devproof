"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Award,
  Bot,
  CheckSquare,
  FileText,
  Globe2,
  KeyRound,
  Loader2,
  Printer,
  ShieldCheck,
  Sparkles,
  Square,
} from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { formatShortDate } from "@/lib/format-date";
import { createClient } from "@/lib/supabase/client";
import type { OrgRole } from "@/types/database";

export interface KtSignoffItemRow {
  id: string;
  packet_id: string;
  topic: string;
  signed_off: boolean;
  signed_off_at: string | null;
}

export interface KtPacketRow {
  id: string;
  title: string;
  summary: string;
  status: "draft" | "in_review" | "certified";
  certified_at: string | null;
  created_at: string;
  items: KtSignoffItemRow[];
}

interface OrgKtWorkspaceProps {
  orgId: string;
  orgName: string;
  userId: string;
  userRole: OrgRole;
  byokProvider: "gemini" | "groq" | null;
  packets: KtPacketRow[];
  promotableEntries: Array<{ id: string; title: string; entry_type: string }>;
}

export function OrgKtWorkspace({
  orgId,
  orgName,
  userId,
  userRole,
  byokProvider,
  packets: initialPackets,
  promotableEntries,
}: OrgKtWorkspaceProps) {
  const router = useRouter();
  const [packets, setPackets] = useState<KtPacketRow[]>(initialPackets);
  const [generatingKt, setGeneratingKt] = useState(false);

  // AI Twin state
  const [twinQuestion, setTwinQuestion] = useState("");
  const [twinLoading, setTwinLoading] = useState(false);
  const [twinAnswer, setTwinAnswer] = useState<string | null>(null);
  const [twinSources, setTwinSources] = useState<
    Array<{ id: string; title: string; entry_type: string }>
  >([]);

  // Weekly Rollup state
  const [rollupLoading, setRollupLoading] = useState(false);
  const [rollupText, setRollupText] = useState<string | null>(null);

  // Sanitize & Promote state
  const [selectedEntryId, setSelectedEntryId] = useState(
    promotableEntries[0]?.id ?? ""
  );
  const [sanitizing, setSanitizing] = useState(false);
  const [sanitizedDraft, setSanitizedDraft] = useState<{
    title: string;
    summary: string;
    body: string;
    redacted_items: string[];
  } | null>(null);
  const [promoting, setPromoting] = useState(false);
  const [promoteNotice, setPromoteNotice] = useState<string | null>(null);

  // BYOK Settings state
  const [provider, setProvider] = useState<"gemini" | "groq">(
    byokProvider ?? "gemini"
  );
  const [byokKey, setByokKey] = useState("");
  const [savingByok, setSavingByok] = useState(false);
  const [byokMessage, setByokMessage] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const isManagerOrAdmin = [
    "org_superadmin",
    "org_admin",
    "dept_branch_admin",
    "manager",
    "admin",
    "owner",
  ].includes(userRole);

  async function generateKtPacket() {
    setGeneratingKt(true);
    setError(null);
    try {
      const res = await fetch("/api/ai-synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "kt_handover", orgId }),
      });
      const data = (await res.json()) as {
        packet?: Omit<KtPacketRow, "items">;
        signoff_items?: KtSignoffItemRow[];
        error?: string;
      };
      if (!res.ok || !data.packet) {
        throw new Error(data.error ?? "Failed to generate KT packet.");
      }
      setPackets((prev) => [
        { ...data.packet!, items: data.signoff_items ?? [] },
        ...prev,
      ]);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "KT synthesis failed.");
    } finally {
      setGeneratingKt(false);
    }
  }

  async function toggleSignoff(packetId: string, item: KtSignoffItemRow) {
    const nextVal = !item.signed_off;
    const supabase = createClient();
    const { error: upErr } = await supabase
      .from("kt_signoff_items")
      .update({
        signed_off: nextVal,
        signed_off_at: nextVal ? new Date().toISOString() : null,
        owner_successor_id: nextVal ? userId : null,
      })
      .eq("id", item.id);

    if (upErr) {
      setError(upErr.message);
      return;
    }

    setPackets((prev) =>
      prev.map((p) =>
        p.id === packetId
          ? {
              ...p,
              items: p.items.map((i) =>
                i.id === item.id
                  ? {
                      ...i,
                      signed_off: nextVal,
                      signed_off_at: nextVal ? new Date().toISOString() : null,
                    }
                  : i
              ),
            }
          : p
      )
    );
  }

  async function certifyPacket(packetId: string) {
    const supabase = createClient();
    const now = new Date().toISOString();
    const { error: upErr } = await supabase
      .from("kt_handover_packets")
      .update({
        status: "certified",
        manager_id: userId,
        certified_at: now,
      })
      .eq("id", packetId);

    if (upErr) {
      setError(upErr.message);
      return;
    }

    setPackets((prev) =>
      prev.map((p) =>
        p.id === packetId ? { ...p, status: "certified", certified_at: now } : p
      )
    );
    router.refresh();
  }

  async function askAiTwin(e: React.FormEvent) {
    e.preventDefault();
    if (twinQuestion.trim().length < 4) return;
    setTwinLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai-synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "ai_twin",
          orgId,
          question: twinQuestion.trim(),
        }),
      });
      const data = (await res.json()) as {
        answer?: string;
        sources?: Array<{ id: string; title: string; entry_type: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "AI Twin query failed.");
      setTwinAnswer(data.answer ?? "");
      setTwinSources(data.sources ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI Twin failed.");
    } finally {
      setTwinLoading(false);
    }
  }

  async function runWeeklyRollup() {
    setRollupLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai-synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "weekly_rollup", orgId }),
      });
      const data = (await res.json()) as {
        rollupMarkdown?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Rollup failed.");
      setRollupText(data.rollupMarkdown ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Weekly rollup failed.");
    } finally {
      setRollupLoading(false);
    }
  }

  async function runSanitize() {
    if (!selectedEntryId) return;
    setSanitizing(true);
    setPromoteNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/ai-synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "sanitize_public",
          orgId,
          entryId: selectedEntryId,
        }),
      });
      const data = (await res.json()) as {
        result?: typeof sanitizedDraft;
        error?: string;
      };
      if (!res.ok || !data.result) {
        throw new Error(data.error ?? "Sanitization failed.");
      }
      setSanitizedDraft(data.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sanitization failed.");
    } finally {
      setSanitizing(false);
    }
  }

  async function publishSanitizedToPublic() {
    if (!sanitizedDraft) return;
    setPromoting(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: insErr } = await supabase.from("proof_entries").insert({
        org_id: null,
        author_id: userId,
        entry_type: "qa_solution",
        title: sanitizedDraft.title,
        summary: sanitizedDraft.summary,
        body_excerpt: sanitizedDraft.body.slice(0, 2300),
        stack_tags: ["promoted-fix"],
        moderation_status: "approved",
      });
      if (insErr) throw insErr;
      setPromoteNotice(
        "Promoted sanitized proof to the Global Public Hub (/qa) for Code Karma!"
      );
      setSanitizedDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Publish failed.");
    } finally {
      setPromoting(false);
    }
  }

  async function saveByok(e: React.FormEvent) {
    e.preventDefault();
    setSavingByok(true);
    setByokMessage(null);
    try {
      const supabase = createClient();
      const { error: upErr } = await supabase
        .from("organizations")
        .update({
          byok_provider: provider,
          byok_api_key_encrypted: byokKey.trim() || null,
        })
        .eq("id", orgId);

      if (upErr) throw upErr;
      setByokKey("");
      setByokMessage("Org BYOK settings updated.");
    } catch (err) {
      setByokMessage(
        err instanceof Error ? err.message : "Failed to save BYOK key."
      );
    } finally {
      setSavingByok(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {/* 1. Zero-KT Handover Engine + Manager Sign-Off Checklist */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-5 w-5 text-amber-500" />
              Zero-KT Early-Release Handover Engine
            </CardTitle>
            <CardDescription>
              Synthesize your docs, blueprints, and solved tickets into a
              sign-off checklist and 1-page Handover Audit Certificate.
            </CardDescription>
          </div>
          <Button size="sm" disabled={generatingKt} onClick={generateKtPacket}>
            {generatingKt ? <Loader2 className="animate-spin" /> : <Sparkles />}
            Generate Handover Packet
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {packets.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No handover packets created yet. Click{" "}
              <strong>Generate Handover Packet</strong> to synthesize one from
              your org artifacts.
            </p>
          ) : (
            packets.map((packet) => {
              const total = packet.items.length;
              const done = packet.items.filter((i) => i.signed_off).length;
              const allSigned = total > 0 && done === total;

              return (
                <div
                  key={packet.id}
                  className="space-y-3 rounded-lg border bg-muted/20 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{packet.title}</h3>
                      <p className="text-xs text-muted-foreground">
                        {packet.summary}
                      </p>
                    </div>
                    <Badge
                      variant={
                        packet.status === "certified" ? "success" : "warning"
                      }
                    >
                      {packet.status === "certified"
                        ? "Audit Certified ✓"
                        : `${done}/${total} Signed Off`}
                    </Badge>
                  </div>

                  <ul className="space-y-1.5">
                    {packet.items.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => toggleSignoff(packet.id, item)}
                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
                        >
                          {item.signed_off ? (
                            <CheckSquare className="h-4 w-4 shrink-0 text-primary" />
                          ) : (
                            <Square className="h-4 w-4 shrink-0 text-muted-foreground" />
                          )}
                          <span
                            className={
                              item.signed_off
                                ? "line-through text-muted-foreground"
                                : ""
                            }
                          >
                            {item.topic}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
                    {packet.status !== "certified" && (
                      <Button
                        size="sm"
                        disabled={!allSigned}
                        onClick={() => certifyPacket(packet.id)}
                      >
                        <Award />
                        {allSigned
                          ? "Issue Handover Audit Certificate"
                          : "Complete All Sign-Offs First"}
                      </Button>
                    )}
                    {packet.status === "certified" && (
                      <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
                        <div>
                          <p className="font-semibold text-emerald-400">
                            HANDOVER AUDIT CERTIFICATE · {orgName.toUpperCase()}
                          </p>
                          <p className="text-muted-foreground">
                            Packet ID: {packet.id.slice(0, 8)} · Certified{" "}
                            {packet.certified_at
                              ? formatShortDate(packet.certified_at)
                              : "Today"}{" "}
                            · {done}/{total} successor sign-offs verified.
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => window.print()}
                        >
                          <Printer />
                          Print Certificate
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* 2. Departed Dev AI Twin (halfvec(768) RAG) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Bot className="h-5 w-5 text-primary" />
            Departed Dev AI Twin
          </CardTitle>
          <CardDescription>
            Ask architecture or debugging questions grounded in this org&apos;s
            indexed docs, blueprints, and TIL logs.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={askAiTwin} className="flex gap-2">
            <Input
              value={twinQuestion}
              onChange={(e) => setTwinQuestion(e.target.value)}
              placeholder="e.g. How does our payment retry queue handle duplicate webhooks?"
            />
            <Button type="submit" disabled={twinLoading}>
              {twinLoading ? <Loader2 className="animate-spin" /> : "Ask Twin"}
            </Button>
          </form>

          {twinAnswer && (
            <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-sm">
              <p className="whitespace-pre-wrap">{twinAnswer}</p>
              {twinSources.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {twinSources.map((s) => (
                    <Badge key={s.id} variant="outline" className="text-[11px]">
                      {s.title}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. Weekly Rollup & Sanitize-to-Public */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileText className="h-4 w-4 text-primary" />
              Weekly Engineering Rollup
            </CardTitle>
            <CardDescription>
              Summarize last 7 days of standups, timesheet hours, and blockers.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              size="sm"
              variant="outline"
              disabled={rollupLoading}
              onClick={runWeeklyRollup}
            >
              {rollupLoading ? <Loader2 className="animate-spin" /> : <Sparkles />}
              Generate Weekly Rollup
            </Button>
            {rollupText && (
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-3 font-sans text-xs leading-relaxed">
                {rollupText}
              </pre>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Globe2 className="h-4 w-4 text-primary" />
              Sanitize &amp; Promote to Public Hub
            </CardTitle>
            <CardDescription>
              Strip company names, internal URLs, and secrets to earn Code Karma
              from an internal fix.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {promotableEntries.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Log an internal TIL or Doc first to promote it.
              </p>
            ) : (
              <>
                <div className="flex gap-2">
                  <select
                    value={selectedEntryId}
                    onChange={(e) => setSelectedEntryId(e.target.value)}
                    className="flex h-9 flex-1 rounded-md border border-input bg-background px-3 py-1 text-xs"
                  >
                    {promotableEntries.map((e) => (
                      <option key={e.id} value={e.id}>
                        [{e.entry_type}] {e.title}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={sanitizing}
                    onClick={runSanitize}
                  >
                    {sanitizing ? <Loader2 className="animate-spin" /> : "Sanitize"}
                  </Button>
                </div>

                {sanitizedDraft && (
                  <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-xs">
                    <p className="font-semibold">{sanitizedDraft.title}</p>
                    <Textarea
                      rows={4}
                      value={sanitizedDraft.body}
                      onChange={(e) =>
                        setSanitizedDraft({
                          ...sanitizedDraft,
                          body: e.target.value,
                        })
                      }
                    />
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        disabled={promoting}
                        onClick={publishSanitizedToPublic}
                      >
                        {promoting && <Loader2 className="animate-spin" />}
                        Publish to Public Q&amp;A
                      </Button>
                    </div>
                  </div>
                )}

                {promoteNotice && (
                  <p className="text-xs text-emerald-400">{promoteNotice}</p>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 4. Org BYOK Settings (Admins / Owners) */}
      {isManagerOrAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="h-4 w-4 text-amber-500" />
              Org BYOK (Bring Your Own AI Key)
            </CardTitle>
            <CardDescription>
              Route all private org AI synthesis through your company&apos;s own
              Gemini or Groq API key.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveByok} className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="byok-provider">Provider</Label>
                <select
                  id="byok-provider"
                  value={provider}
                  onChange={(e) =>
                    setProvider(e.target.value as "gemini" | "groq")
                  }
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  <option value="gemini">Google Gemini Flash</option>
                  <option value="groq">Groq (Llama 3.3 70B)</option>
                </select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="byok-key">API Key (leave blank to clear)</Label>
                <div className="flex gap-2">
                  <Input
                    id="byok-key"
                    type="password"
                    placeholder="AIza... or gsk_..."
                    value={byokKey}
                    onChange={(e) => setByokKey(e.target.value)}
                  />
                  <Button type="submit" disabled={savingByok}>
                    {savingByok ? <Loader2 className="animate-spin" /> : "Save"}
                  </Button>
                </div>
              </div>
              {byokMessage && (
                <p className="text-xs text-muted-foreground sm:col-span-3">
                  {byokMessage}
                </p>
              )}
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
