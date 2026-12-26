import type { SupabaseClient } from "@supabase/supabase-js";

const BLOB_BUCKET = "devproof-blobs";
const EXCERPT_LIMIT = 1500;

export interface OffloadResult {
  bodyExcerpt: string;
  bodyStoragePath: string | null;
}

/**
 * Offloads long Markdown bodies (> 1500 chars) to Supabase Storage
 * so PostgreSQL stays lean within the 500 MB free tier.
 */
export async function offloadMarkdownIfNeeded(
  supabase: SupabaseClient,
  markdown: string,
  scope: { orgId: string | null; userId: string }
): Promise<OffloadResult> {
  const trimmed = markdown.trim();
  if (trimmed.length <= EXCERPT_LIMIT) {
    return { bodyExcerpt: trimmed, bodyStoragePath: null };
  }

  const fileId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const storagePath = scope.orgId
    ? `org/${scope.orgId}/${fileId}.md`
    : `public/${scope.userId}/${fileId}.md`;

  const blob = new Blob([trimmed], { type: "text/markdown;charset=utf-8" });
  const { error } = await supabase.storage
    .from(BLOB_BUCKET)
    .upload(storagePath, blob, {
      contentType: "text/markdown",
      upsert: false,
    });

  if (error) {
    // Fallback cleanly to truncated excerpt if storage bucket isn't provisioned yet
    return {
      bodyExcerpt: trimmed.slice(0, 2350),
      bodyStoragePath: null,
    };
  }

  return {
    bodyExcerpt: `${trimmed.slice(0, EXCERPT_LIMIT)}…`,
    bodyStoragePath: storagePath,
  };
}

export function parseStackTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((t) => t.trim().toLowerCase().replace(/^#/, ""))
        .filter((t) => t.length > 0 && t.length <= 32)
    )
  ).slice(0, 8);
}
