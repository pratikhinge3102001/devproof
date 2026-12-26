import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import {
  OrgKtWorkspace,
  type KtPacketRow,
  type KtSignoffItemRow,
} from "@/components/OrgKtWorkspace";
import { requireVerifiedOrgAccess } from "@/lib/org-access";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Zero-KT Handover & AI Twin",
};

export const dynamic = "force-dynamic";

export default async function OrgKtPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const { org, role, profile } = await requireVerifiedOrgAccess(orgSlug);

  const supabase = await createClient();
  const [{ data: rawPackets }, { data: rawItems }, { data: orgEntries }] =
    await Promise.all([
      supabase
        .from("kt_handover_packets")
        .select("id, title, summary, status, certified_at, created_at")
        .eq("org_id", org.id)
        .order("created_at", { ascending: false })
        .limit(10),
      supabase
        .from("kt_signoff_items")
        .select("id, packet_id, topic, signed_off, signed_off_at")
        .eq("org_id", org.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("proof_entries")
        .select("id, title, entry_type")
        .eq("org_id", org.id)
        .in("entry_type", ["til", "doc", "blueprint", "autopsy"])
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

  const itemsByPacket = new Map<string, KtSignoffItemRow[]>();
  for (const item of (rawItems ?? []) as KtSignoffItemRow[]) {
    const list = itemsByPacket.get(item.packet_id) ?? [];
    list.push(item);
    itemsByPacket.set(item.packet_id, list);
  }

  const packets: KtPacketRow[] = (rawPackets ?? []).map((p) => ({
    id: p.id as string,
    title: p.title as string,
    summary: p.summary as string,
    status: p.status as KtPacketRow["status"],
    certified_at: (p.certified_at as string | null) ?? null,
    created_at: p.created_at as string,
    items: itemsByPacket.get(p.id as string) ?? [],
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <ShieldCheck className="h-6 w-6 text-amber-500" />
          {org.name} · Zero-KT Engine &amp; AI Synthesizer
        </h1>
        <p className="text-sm text-muted-foreground">
          Early-Release Handover Packets, Audit Certificates, Departed Dev AI
          Twin, Weekly Rollups, and Sanitized Public Promotion.
        </p>
      </div>

      <OrgKtWorkspace
        orgId={org.id}
        orgName={org.name}
        userId={profile.id}
        userRole={role}
        byokProvider={org.byok_provider}
        packets={packets}
        promotableEntries={
          (orgEntries ?? []) as Array<{
            id: string;
            title: string;
            entry_type: string;
          }>
        }
      />
    </div>
  );
}
