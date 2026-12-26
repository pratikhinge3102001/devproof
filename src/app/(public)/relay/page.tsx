import type { Metadata } from "next";
import { Radio } from "lucide-react";
import { NoticeRelayBoard } from "@/components/NoticeRelayBoard";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaceContext } from "@/lib/workspace";
import type { RoleRelay } from "@/types/database";

export const metadata: Metadata = {
  title: "Two-Tier Notice Period Relay",
};

export const dynamic = "force-dynamic";

export default async function NoticeRelayPage() {
  const { profile } = await getWorkspaceContext();
  let relays: RoleRelay[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("role_relays")
      .select("*")
      .is("org_id", null)
      .in("relay_type", ["stealth_signal", "official_backfill"])
      .eq("status", "active")
      .eq("moderation_status", "approved")
      .order("created_at", { ascending: false })
      .limit(30)
      .returns<RoleRelay[]>();

    relays = data ?? [];
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Radio className="h-6 w-6 text-primary" />
          Two-Tier Notice Period Relay
        </h1>
        <p className="text-sm text-muted-foreground">
          Match serving-notice engineers with warm backfill slots — either
          anonymously (Tier 1 Stealth Signal) or transparently with manager
          approval (Tier 2 Official Backfill).
        </p>
      </div>

      <NoticeRelayBoard
        relays={relays}
        currentUser={
          profile ? { id: profile.id, username: profile.username } : null
        }
      />
    </div>
  );
}
