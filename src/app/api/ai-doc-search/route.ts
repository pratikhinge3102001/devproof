import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { generateEmbedding768 } from "@/lib/ai/client";
import { scrubSecrets } from "@/lib/security/scrub";
import { createClient } from "@/lib/supabase/server";

const searchSchema = z.object({
  query: z.string().min(2).max(500),
  orgId: z.string().uuid().nullable().optional().default(null),
  entryTypes: z
    .array(
      z.enum([
        "qa_solution",
        "til",
        "blueprint",
        "doc",
        "external_doc",
        "standup",
        "timesheet",
        "autopsy",
      ])
    )
    .optional(),
  limit: z.number().int().min(1).max(30).optional().default(12),
});

export async function POST(request: NextRequest) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = searchSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { query, orgId, entryTypes, limit } = parsed.data;
  const cleanQuery = scrubSecrets(query.trim()).sanitized;
  const supabase = await createClient();

  if (orgId) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
  }

  // Try halfvec(768) semantic search first when GEMINI_API_KEY is available
  if (process.env.GEMINI_API_KEY) {
    try {
      const embedding = await generateEmbedding768(cleanQuery);
      const vectorLiteral = `[${embedding.join(",")}]`;

      const { data, error } = await supabase.rpc("search_proof_entries", {
        query_embedding: vectorLiteral,
        target_org_id: orgId,
        match_threshold: 0.35,
        match_count: limit,
        filter_entry_types: entryTypes ?? null,
      });

      if (!error && Array.isArray(data) && data.length > 0) {
        return NextResponse.json({
          mode: "semantic_halfvec_768",
          results: data,
        });
      }
    } catch {
      // Fall back to keyword search below if embedding call fails or no vectors indexed yet
    }
  }

  // Fallback: RLS-isolated keyword search across title, summary, and excerpt
  let fallback = supabase
    .from("proof_entries")
    .select(
      "id, org_id, author_id, entry_type, title, summary, body_storage_path, proof_url, external_doc_url, stack_tags, version_tag, karma_count, created_at"
    )
    .or(
      `title.ilike.%${cleanQuery.replace(/[%_,]/g, "")}%,summary.ilike.%${cleanQuery.replace(
        /[%_,]/g,
        ""
      )}%`
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (orgId) {
    fallback = fallback.eq("org_id", orgId);
  } else {
    fallback = fallback.is("org_id", null).eq("moderation_status", "approved");
  }

  if (entryTypes && entryTypes.length > 0) {
    fallback = fallback.in("entry_type", entryTypes);
  }

  const { data: rows, error: fallbackError } = await fallback;
  if (fallbackError) {
    return NextResponse.json({ error: fallbackError.message }, { status: 500 });
  }

  return NextResponse.json({
    mode: "keyword_fallback",
    results: rows ?? [],
  });
}
