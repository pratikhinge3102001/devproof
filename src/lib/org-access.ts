import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Organization, OrgRole, Profile } from "@/types/database";

export interface VerifiedOrgAccess {
  org: Pick<Organization, "id" | "slug" | "name" | "domain" | "byok_provider">;
  role: OrgRole;
  profile: Profile;
}

export async function requireVerifiedOrgAccess(
  orgSlug: string
): Promise<VerifiedOrgAccess> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/org/${orgSlug}/docs`)}`);
  }

  const { data: org } = await supabase
    .from("organizations")
    .select("id, slug, name, domain, byok_provider")
    .eq("slug", orgSlug)
    .maybeSingle<Pick<Organization, "id" | "slug" | "name" | "domain" | "byok_provider">>();

  if (!org) {
    notFound();
  }

  const [{ data: membership }, { data: profile }] = await Promise.all([
    supabase
      .from("org_members")
      .select("role, verified")
      .eq("org_id", org.id)
      .eq("user_id", user.id)
      .eq("verified", true)
      .maybeSingle<{ role: OrgRole; verified: boolean }>(),
    supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single<Profile>(),
  ]);

  if (!membership || !profile) {
    redirect("/org/join");
  }

  return { org, role: membership.role, profile };
}
