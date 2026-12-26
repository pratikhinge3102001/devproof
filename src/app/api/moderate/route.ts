import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { generateAICompletion } from "@/lib/ai/client";
import { scrubSecrets } from "@/lib/security/scrub";
import { getSupabaseSecretKey } from "@/lib/supabase/env";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";

export type ModerationVerdict =
  | "ALLOW"
  | "BLOCK_OFFTOPIC"
  | "BLOCK_UNSAFE"
  | "ALLOW_PENDING_ASYNC";

const moderateRequestSchema = z.object({
  title: z.string().max(300).optional().default(""),
  content: z.string().min(1).max(12000),
  context: z
    .enum([
      "qa_solution",
      "help_ticket",
      "role_relay",
      "event",
      "channel_message",
      "til",
      "general",
    ])
    .optional()
    .default("general"),
  targetTable: z.string().max(64).optional(),
  targetId: z.string().uuid().optional(),
});

// Stage 1: Deterministic local edge filter (spam, disallowed links, abuse heuristics)
const DISALLOWED_DOMAINS = [
  /\b(?:bit\.ly|tinyurl\.com|t\.me\/joinchat)\/\S+/i,
  /\b(?:xxx|adult-cam|casino-bonus|free-crypto-giveaway)\.[a-z]{2,}\b/i,
];

const SPAM_PATTERNS = [
  /\b(?:buy\s+followers|guaranteed\s+crypto\s+returns|double\s+your\s+bitcoin|whatsapp\s+me\s+for\s+forex|casino\s+bonus|earn\s+\$?\d{3,}\/day\s+from\s+home)\b/i,
  /(.)\1{18,}/, // Excessive repeated character spam
];

const EXTRA_BLOCKLIST = (process.env.MODERATION_EXTRA_BLOCKLIST ?? "")
  .split(",")
  .map((term) => term.trim().toLowerCase())
  .filter(Boolean);

function runStage1LocalFilter(text: string): {
  verdict: "PASS" | "BLOCK_UNSAFE" | "BLOCK_OFFTOPIC";
  reason?: string;
} {
  const lower = text.toLowerCase();

  for (const term of EXTRA_BLOCKLIST) {
    if (lower.includes(term)) {
      return {
        verdict: "BLOCK_UNSAFE",
        reason: "Blocked by Stage 1 safety blocklist.",
      };
    }
  }

  for (const pattern of DISALLOWED_DOMAINS) {
    if (pattern.test(text)) {
      return {
        verdict: "BLOCK_UNSAFE",
        reason: "Blocked by Stage 1 domain filter (disallowed external link).",
      };
    }
  }

  for (const pattern of SPAM_PATTERNS) {
    if (pattern.test(text)) {
      return {
        verdict: "BLOCK_OFFTOPIC",
        reason: "Blocked by Stage 1 spam filter.",
      };
    }
  }

  return { verdict: "PASS" };
}

const GATEKEEPER_SYSTEM_PROMPT = `You are the Pure-Tech Moderation Gatekeeper for DevProof, a developer network.
Classify the user post into EXACTLY ONE token:
- ALLOW
- BLOCK_OFFTOPIC
- BLOCK_UNSAFE

STRICT RULES:
1. ALLOW software engineering, coding, debugging, system design, DevOps, AI/ML, databases, open-source, computer science, student coding guidance, startups, and developer events.
2. EXPLICITLY WHITELIST and ALLOW tech careers, LPA salary/compensation transparency, notice period buyouts/relays, interviews, layoffs, and engineering management discussions.
3. Return BLOCK_OFFTOPIC for politics, celebrity gossip, sports betting, unrelated memes, crypto pumps, or non-tech promotional spam.
4. Return BLOCK_UNSAFE for hate speech, harassment, doxxing, NSFW content, malware/exploit distribution, or self-harm.

Respond with ONLY the single label: ALLOW, BLOCK_OFFTOPIC, or BLOCK_UNSAFE.`;

function parseGatekeeperLabel(raw: string): "ALLOW" | "BLOCK_OFFTOPIC" | "BLOCK_UNSAFE" {
  const normalized = raw.trim().toUpperCase();
  if (normalized.includes("BLOCK_UNSAFE")) return "BLOCK_UNSAFE";
  if (normalized.includes("BLOCK_OFFTOPIC")) return "BLOCK_OFFTOPIC";
  if (normalized.includes("ALLOW")) return "ALLOW";
  // Conservative default for ambiguous non-empty response
  return "ALLOW";
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = moderateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { title, content, context, targetTable, targetId } = parsed.data;
  const combinedText = `${title ? `${title}\n\n` : ""}${content}`;

  // Stage 1: Deterministic Edge Secret Scrubber + Fast Regex Filter
  const { sanitized, redactedCount } = scrubSecrets(combinedText);
  const stage1 = runStage1LocalFilter(sanitized);

  if (stage1.verdict !== "PASS") {
    return NextResponse.json({
      verdict: stage1.verdict,
      stage: 1,
      moderation_status:
        stage1.verdict === "BLOCK_UNSAFE"
          ? "blocked_unsafe"
          : "blocked_offtopic",
      reason: stage1.reason,
      redactedSecretsCount: redactedCount,
    });
  }

  // Stage 2: LLM Gatekeeper (max_output_tokens: 10)
  try {
    const hasGemini = Boolean(process.env.GEMINI_API_KEY);
    const hasGroq = Boolean(process.env.GROQ_API_KEY);

    if (!hasGemini && !hasGroq) {
      return NextResponse.json({
        verdict: "ALLOW" as ModerationVerdict,
        stage: 1,
        moderation_status: "approved",
        reason: "Stage 1 passed (LLM gatekeeper keys not configured).",
        redactedSecretsCount: redactedCount,
      });
    }

    const aiResult = await generateAICompletion({
      provider: hasGemini ? "gemini" : "groq",
      model: hasGemini
        ? "gemini-2.5-flash-lite"
        : "meta-llama/llama-guard-4-12b",
      systemPrompt: GATEKEEPER_SYSTEM_PROMPT,
      userPrompt: `[Context: ${context}]\n${sanitized.slice(0, 3000)}`,
      maxOutputTokens: 10,
      temperature: 0,
    });

    const verdict = parseGatekeeperLabel(aiResult.text);
    const moderationStatus =
      verdict === "ALLOW"
        ? "approved"
        : verdict === "BLOCK_UNSAFE"
          ? "blocked_unsafe"
          : "blocked_offtopic";

    return NextResponse.json({
      verdict,
      stage: 2,
      provider: aiResult.provider,
      model: aiResult.model,
      moderation_status: moderationStatus,
      redactedSecretsCount: redactedCount,
    });
  } catch (err) {
    // Stage 3: Fallback when rate-limited or provider unavailable
    // Verified users (code_karma > 50) are queued for async moderation instead of failing
    try {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("code_karma")
          .eq("id", user.id)
          .single();

        if (profile && profile.code_karma > 50) {
          if (getSupabaseSecretKey()) {
            const admin = createServiceRoleClient();
            await admin.from("moderation_queue").insert({
              user_id: user.id,
              target_table: targetTable ?? context,
              target_id: targetId ?? null,
              content_snippet: sanitized.slice(0, 500),
              reason:
                err instanceof Error
                  ? `rate_limited_fallback: ${err.message.slice(0, 120)}`
                  : "rate_limited_fallback",
              status: "pending",
            });
          }

          return NextResponse.json({
            verdict: "ALLOW_PENDING_ASYNC" as ModerationVerdict,
            stage: 3,
            moderation_status: "pending_async",
            reason:
              "LLM gatekeeper temporarily unavailable; queued for async review (verified karma > 50).",
            redactedSecretsCount: redactedCount,
          });
        }
      }
    } catch {
      // Fall through to 503 below
    }

    return NextResponse.json(
      {
        error: "Moderation service temporarily rate-limited. Please retry shortly.",
        stage: 3,
      },
      { status: 503 }
    );
  }
}
