import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  generateAICompletion,
  generateEmbedding768,
  type BYOKConfig,
} from "@/lib/ai/client";
import { scrubSecrets } from "@/lib/security/scrub";
import { getSupabaseSecretKey } from "@/lib/supabase/env";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";

const synthesizeSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("kt_handover"),
    orgId: z.string().uuid(),
    departingUserId: z.string().uuid().optional(),
    title: z.string().min(3).max(160).optional(),
  }),
  z.object({
    mode: z.literal("ai_twin"),
    orgId: z.string().uuid(),
    question: z.string().min(4).max(1000),
  }),
  z.object({
    mode: z.literal("sanitize_public"),
    orgId: z.string().uuid(),
    entryId: z.string().uuid().optional(),
    title: z.string().max(200).optional(),
    content: z.string().max(12000).optional(),
  }),
  z.object({
    mode: z.literal("proof_packet"),
    username: z.string().min(2).max(80).optional(),
    targetStackTags: z.array(z.string()).max(15).optional().default([]),
    roleTitle: z.string().max(160).optional(),
  }),
  z.object({
    mode: z.literal("weekly_rollup"),
    orgId: z.string().uuid(),
  }),
]);

async function resolveOrgByok(orgId: string): Promise<BYOKConfig | null> {
  if (!getSupabaseSecretKey()) return null;
  const admin = createServiceRoleClient();
  const { data } = await admin
    .from("organizations")
    .select("byok_provider, byok_api_key_encrypted")
    .eq("id", orgId)
    .maybeSingle();

  if (
    data?.byok_provider &&
    data?.byok_api_key_encrypted &&
    (data.byok_provider === "gemini" || data.byok_provider === "groq")
  ) {
    return {
      provider: data.byok_provider,
      apiKey: data.byok_api_key_encrypted,
    };
  }
  return null;
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    const cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = synthesizeSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && parsed.data.mode !== "proof_packet") {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  const hasDefaultAI = Boolean(
    process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY
  );

  // -------------------------------------------------------------------------
  // MODE 1: kt_handover (Early-Release Handover Packet + Sign-Off Checklist)
  // -------------------------------------------------------------------------
  if (parsed.data.mode === "kt_handover") {
    const { orgId, departingUserId, title } = parsed.data;
    const targetUserId = departingUserId ?? user!.id;
    const byok = await resolveOrgByok(orgId);

    const [{ data: entries }, { data: tickets }] = await Promise.all([
      supabase
        .from("proof_entries")
        .select("title, entry_type, summary, proof_url, external_doc_url, stack_tags")
        .eq("org_id", orgId)
        .eq("author_id", targetUserId)
        .order("created_at", { ascending: false })
        .limit(25),
      supabase
        .from("help_tickets")
        .select("title, ticket_type, status, context_url, specific_question")
        .eq("org_id", orgId)
        .or(`author_id.eq.${targetUserId},resolved_by.eq.${targetUserId}`)
        .limit(15),
    ]);

    const contextPayload = scrubSecrets(
      JSON.stringify({ entries: entries ?? [], tickets: tickets ?? [] })
    ).sanitized;

    interface KtPayload {
      summary: string;
      critical_systems: string[];
      runbooks: Array<{ title: string; reference_url: string | null }>;
      signoff_topics: string[];
    }

    const fallbackKt: KtPayload = {
      summary: `Structured handover packet covering ${(entries ?? []).length} internal proof entries and ${(tickets ?? []).length} resolved/active tickets.`,
      critical_systems: Array.from(
        new Set((entries ?? []).flatMap((e) => (e.stack_tags as string[]) ?? []))
      ).slice(0, 6),
      runbooks: (entries ?? []).slice(0, 6).map((e) => ({
        title: e.title as string,
        reference_url:
          (e.external_doc_url as string | null) ??
          (e.proof_url as string | null) ??
          null,
      })),
      signoff_topics: [
        "Production deployment & rollback runbook verified",
        "Database migrations, schemas, and secrets rotation documented",
        "Open PRs, bug rescues, and on-call alerts transferred",
        "External Drive/GitHub documentation links accessible to successor",
      ],
    };

    let ktData = fallbackKt;
    if (hasDefaultAI || byok) {
      try {
        const res = await generateAICompletion({
          byok,
          jsonMode: true,
          maxOutputTokens: 1500,
          systemPrompt: `You are DevProof's Zero-KT Handover Engine. Return strict JSON with keys:
{
  "summary": "2-3 sentence executive handover summary",
  "critical_systems": ["system or service name"],
  "runbooks": [{"title": "...", "reference_url": "... or null"}],
  "signoff_topics": ["4 to 7 concrete checklist items a successor must verify before manager sign-off"]
}`,
          userPrompt: `Synthesize an Early-Release KT Handover Packet from this engineer's org artifacts:\n${contextPayload.slice(0, 9000)}`,
        });
        ktData = safeJsonParse<KtPayload>(res.text, fallbackKt);
      } catch {
        // Use deterministic fallbackKt
      }
    }

    const packetTitle =
      title?.trim() ||
      `Zero-KT Handover Packet · ${new Date().toISOString().slice(0, 10)}`;

    const { data: packet, error: packetErr } = await supabase
      .from("kt_handover_packets")
      .insert({
        org_id: orgId,
        departing_user_id: targetUserId,
        title: packetTitle,
        summary: ktData.summary,
        status: "in_review",
      })
      .select("*")
      .single();

    if (packetErr || !packet) {
      return NextResponse.json(
        { error: packetErr?.message ?? "Failed to create handover packet" },
        { status: 500 }
      );
    }

    const topics =
      ktData.signoff_topics?.length > 0
        ? ktData.signoff_topics
        : fallbackKt.signoff_topics;

    const { data: items } = await supabase
      .from("kt_signoff_items")
      .insert(
        topics.slice(0, 8).map((topic) => ({
          packet_id: packet.id,
          org_id: orgId,
          topic,
          signed_off: false,
        }))
      )
      .select("*");

    return NextResponse.json({
      mode: "kt_handover",
      packet,
      signoff_items: items ?? [],
      synthesis: ktData,
    });
  }

  // -------------------------------------------------------------------------
  // MODE 2: ai_twin (Vector RAG over departed/internal org docs & solved bugs)
  // -------------------------------------------------------------------------
  if (parsed.data.mode === "ai_twin") {
    const { orgId, question } = parsed.data;
    const cleanQ = scrubSecrets(question).sanitized;
    const byok = await resolveOrgByok(orgId);

    let sources: Array<{
      id: string;
      title: string;
      summary: string;
      proof_url: string | null;
      external_doc_url: string | null;
      entry_type: string;
    }> = [];

    if (process.env.GEMINI_API_KEY) {
      try {
        const emb = await generateEmbedding768(cleanQ);
        const { data } = await supabase.rpc("search_proof_entries", {
          query_embedding: `[${emb.join(",")}]`,
          target_org_id: orgId,
          match_threshold: 0.3,
          match_count: 6,
          filter_entry_types: ["doc", "external_doc", "blueprint", "til", "autopsy"],
        });
        if (Array.isArray(data)) {
          sources = data;
        }
      } catch {
        // Fallback below
      }
    }

    if (sources.length === 0) {
      const { data } = await supabase
        .from("proof_entries")
        .select("id, title, summary, proof_url, external_doc_url, entry_type")
        .eq("org_id", orgId)
        .in("entry_type", ["doc", "external_doc", "blueprint", "til", "autopsy"])
        .order("created_at", { ascending: false })
        .limit(8);
      sources = (data ?? []) as typeof sources;
    }

    const fallbackAnswer =
      sources.length > 0
        ? `Based on ${sources.length} internal org records, the closest references are: ${sources
            .slice(0, 3)
            .map((s) => `"${s.title}" — ${s.summary}`)
            .join(" | ")}`
        : "No internal docs, TILs, or blueprints have been indexed for this org yet.";

    let answer = fallbackAnswer;
    if ((hasDefaultAI || byok) && sources.length > 0) {
      try {
        const res = await generateAICompletion({
          byok,
          maxOutputTokens: 900,
          systemPrompt:
            "You are the Departed Engineer AI Twin for a private engineering organization. Answer concisely using ONLY the provided internal docs/TILs/blueprints. Cite titles clearly and never fabricate internal details.",
          userPrompt: `Question: ${cleanQ}\n\nInternal Context:\n${JSON.stringify(
            sources
          )}`,
        });
        if (res.text) answer = res.text;
      } catch {
        // Use fallbackAnswer
      }
    }

    return NextResponse.json({
      mode: "ai_twin",
      answer,
      sources,
    });
  }

  // -------------------------------------------------------------------------
  // MODE 3: sanitize_public (Strip company names/URLs/secrets for Public Hub)
  // -------------------------------------------------------------------------
  if (parsed.data.mode === "sanitize_public") {
    const { orgId, entryId, title, content } = parsed.data;
    const byok = await resolveOrgByok(orgId);

    let sourceTitle = title ?? "";
    let sourceBody = content ?? "";

    if (entryId) {
      const { data: entry } = await supabase
        .from("proof_entries")
        .select("title, summary, body_excerpt")
        .eq("id", entryId)
        .eq("org_id", orgId)
        .maybeSingle();

      if (entry) {
        sourceTitle = entry.title;
        sourceBody = `${entry.summary}\n\n${entry.body_excerpt ?? ""}`.trim();
      }
    }

    const scrubbedTitle = scrubSecrets(sourceTitle);
    const scrubbedBody = scrubSecrets(sourceBody);

    interface SanitizedOut {
      title: string;
      summary: string;
      body: string;
      redacted_items: string[];
    }

    const fallback: SanitizedOut = {
      title: scrubbedTitle.sanitized || "Sanitized Engineering Fix",
      summary: scrubbedBody.sanitized.slice(0, 220),
      body: scrubbedBody.sanitized,
      redacted_items: scrubbedBody.matches.map(
        (m) => `${m.category} (${m.count})`
      ),
    };

    let result = fallback;
    if (hasDefaultAI || byok) {
      try {
        const res = await generateAICompletion({
          byok,
          jsonMode: true,
          maxOutputTokens: 1400,
          systemPrompt: `You sanitize private engineering notes for publication on a public developer network.
Strip ALL company names, internal service names, customer names, proprietary hostnames, and secrets. Replace them with generic equivalents (e.g. "AcmeService" -> "OrderService").
Return strict JSON: {"title": "...", "summary": "...", "body": "...", "redacted_items": ["..."]}`,
          userPrompt: `Title: ${scrubbedTitle.sanitized}\n\nContent:\n${scrubbedBody.sanitized.slice(0, 7000)}`,
        });
        result = safeJsonParse<SanitizedOut>(res.text, fallback);
      } catch {
        // Use deterministic scrubbed fallback
      }
    }

    return NextResponse.json({
      mode: "sanitize_public",
      result,
      edgeRedactedCount:
        scrubbedTitle.redactedCount + scrubbedBody.redactedCount,
    });
  }

  // -------------------------------------------------------------------------
  // MODE 4: proof_packet (Recruiter-ready Proof-of-Work summary + match %)
  // -------------------------------------------------------------------------
  if (parsed.data.mode === "proof_packet") {
    const { username, targetStackTags, roleTitle } = parsed.data;

    let profileQuery = supabase.from("profiles").select("*");
    if (username) {
      profileQuery = profileQuery.eq("username", username);
    } else if (user) {
      profileQuery = profileQuery.eq("id", user.id);
    } else {
      return NextResponse.json(
        { error: "Provide username or sign in" },
        { status: 400 }
      );
    }

    const { data: profile } = await profileQuery.maybeSingle();
    if (!profile) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }

    const [{ data: proofs }, { count: resolvedCount }] = await Promise.all([
      supabase
        .from("proof_entries")
        .select("title, entry_type, summary, proof_url, stack_tags, karma_count, version_tag")
        .is("org_id", null)
        .eq("author_id", profile.id)
        .eq("moderation_status", "approved")
        .order("karma_count", { ascending: false })
        .limit(10),
      supabase
        .from("help_tickets")
        .select("id", { count: "exact", head: true })
        .is("org_id", null)
        .eq("resolved_by", profile.id)
        .eq("status", "resolved"),
    ]);

    const userTags = new Set<string>([
      ...((profile.stack_tags as string[]) ?? []).map((t) => t.toLowerCase()),
      ...(proofs ?? []).flatMap((p) =>
        ((p.stack_tags as string[]) ?? []).map((t) => t.toLowerCase())
      ),
    ]);

    const normalizedTarget = targetStackTags.map((t) => t.toLowerCase());
    const matchedTags = normalizedTarget.filter((t) => userTags.has(t));
    const stackMatchPct =
      normalizedTarget.length > 0
        ? Math.round((matchedTags.length / normalizedTarget.length) * 100)
        : 100;

    const prLinks = (proofs ?? [])
      .map((p) => ({
        title: p.title as string,
        url: p.proof_url as string | null,
        verifications: p.karma_count as number,
      }))
      .filter((p) => Boolean(p.url));

    let executiveSummary = `@${profile.username} has ${profile.code_karma} Code Karma across ${(proofs ?? []).length} verified public proofs and ${resolvedCount ?? 0} resolved guidance tickets.`;

    if (hasDefaultAI) {
      try {
        const res = await generateAICompletion({
          maxOutputTokens: 350,
          systemPrompt:
            "Write a crisp 2-3 sentence recruiter-ready Proof-of-Work summary grounded strictly in the provided verified proofs, Code Karma, and stack match. No buzzwords.",
          userPrompt: JSON.stringify({
            username: profile.username,
            roleTitle: roleTitle ?? "Engineering Role",
            code_karma: profile.code_karma,
            stack_match_pct: stackMatchPct,
            matched_tags: matchedTags,
            last_working_day: profile.last_working_day,
            top_proofs: (proofs ?? []).slice(0, 5),
          }),
        });
        if (res.text) executiveSummary = res.text;
      } catch {
        // Keep deterministic summary
      }
    }

    return NextResponse.json({
      mode: "proof_packet",
      packet: {
        username: profile.username,
        full_name: profile.full_name,
        github_username: profile.github_username,
        code_karma: profile.code_karma,
        last_working_day: profile.last_working_day,
        stack_match_pct: stackMatchPct,
        matched_tags: matchedTags,
        resolved_tickets: resolvedCount ?? 0,
        proof_links: prLinks,
        executive_summary: executiveSummary,
      },
    });
  }

  // -------------------------------------------------------------------------
  // MODE 5: weekly_rollup (Team timesheets + completed work + blockers)
  // -------------------------------------------------------------------------
  const { orgId } = parsed.data;
  const byok = await resolveOrgByok(orgId);
  const sinceIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data: recentEntries } = await supabase
    .from("proof_entries")
    .select("entry_type, title, summary, metadata, created_at")
    .eq("org_id", orgId)
    .in("entry_type", ["standup", "timesheet"])
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: false })
    .limit(80);

  const standups = (recentEntries ?? []).filter((e) => e.entry_type === "standup");
  const timesheets = (recentEntries ?? []).filter((e) => e.entry_type === "timesheet");

  const hoursByCategory: Record<string, number> = {};
  for (const t of timesheets) {
    const meta = (t.metadata as { category?: string; hours?: number }) ?? {};
    const cat = meta.category ?? "Feature Dev";
    hoursByCategory[cat] = (hoursByCategory[cat] ?? 0) + (Number(meta.hours) || 0);
  }

  const blockers = standups
    .map((s) => (s.metadata as { blockers?: string } | null)?.blockers?.trim())
    .filter((b): b is string => Boolean(b));

  let rollupMarkdown = `### Weekly Engineering Rollup\n- **Standups logged:** ${standups.length}\n- **Timesheet entries:** ${timesheets.length}\n- **Hours by category:** ${
    Object.entries(hoursByCategory)
      .map(([k, v]) => `${k}: ${v.toFixed(1)}h`)
      .join(", ") || "None logged"
  }\n- **Active blockers:** ${blockers.length > 0 ? blockers.join("; ") : "None reported"}`;

  if ((hasDefaultAI || byok) && (standups.length > 0 || timesheets.length > 0)) {
    try {
      const res = await generateAICompletion({
        byok,
        maxOutputTokens: 800,
        systemPrompt:
          "Summarize the team's last 7 days of standups and timesheets into a crisp executive engineering rollup with 3 sections: Shipped Highlights, Effort Breakdown, and Active Blockers.",
        userPrompt: scrubSecrets(
          JSON.stringify({ hoursByCategory, blockers, standups: standups.slice(0, 20) })
        ).sanitized,
      });
      if (res.text) rollupMarkdown = res.text;
    } catch {
      // Keep deterministic rollup
    }
  }

  return NextResponse.json({
    mode: "weekly_rollup",
    hoursByCategory,
    blockers,
    rollupMarkdown,
  });
}
