import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { OrgRole, Profile, WorkspaceContextData } from "@/types/database";

interface MembershipRow {
  role: OrgRole;
  organizations: {
    id: string;
    slug: string;
    name: string;
    domain: string;
  } | null;
}

/**
 * Loads the signed-in profile and the user's VERIFIED org memberships.
 * Returns an empty context when Supabase is not configured or user is signed out.
 */
export async function getWorkspaceContext(): Promise<WorkspaceContextData> {
  if (!isSupabaseConfigured()) {
    return { profile: null, organizations: [] };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { profile: null, organizations: [] };

  const [{ data: profile }, { data: memberships }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle<Profile>(),
    supabase
      .from("org_members")
      .select("role, organizations(id, slug, name, domain)")
      .eq("user_id", user.id)
      .eq("verified", true)
      .returns<MembershipRow[]>(),
  ]);

  const organizations = (memberships ?? [])
    .filter((m): m is MembershipRow & { organizations: NonNullable<MembershipRow["organizations"]> } =>
      Boolean(m.organizations)
    )
    .map((m) => ({
      id: m.organizations.id,
      slug: m.organizations.slug,
      name: m.organizations.name,
      domain: m.organizations.domain,
      role: m.role,
    }));

  return { profile: profile ?? null, organizations };
}
