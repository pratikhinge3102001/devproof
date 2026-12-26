-- ============================================================================
-- DevProof Final Migration:
--   1. Multi-Tier RBAC Roles (Platform Superadmin + Org Superadmin + Org Admin
--      + Department/Branch Admin + Manager + Mentor + Org Member + Guest Reviewer)
--      working for BOTH Companies and Colleges / Intercollege Councils
--   2. Departments / Branches table (org_departments)
--   3. Intercollege Club & Hackathon Events + Team Registrations
--   4. Realtime Publication on channel_messages
--
-- Safe & 100% idempotent to run in Supabase SQL Editor.
-- ============================================================================

-- 1. Platform-level role on profiles (superadmin / moderator / user)
DO $$ BEGIN
  CREATE TYPE public.platform_role AS ENUM ('user', 'moderator', 'superadmin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS platform_role public.platform_role NOT NULL DEFAULT 'user';

-- 2. Expand org_role enum for Company & College hierarchies
-- (PostgreSQL ADD VALUE IF NOT EXISTS is safe and idempotent)
ALTER TYPE public.org_role ADD VALUE IF NOT EXISTS 'org_superadmin';
ALTER TYPE public.org_role ADD VALUE IF NOT EXISTS 'org_admin';
ALTER TYPE public.org_role ADD VALUE IF NOT EXISTS 'dept_branch_admin';
ALTER TYPE public.org_role ADD VALUE IF NOT EXISTS 'mentor';
ALTER TYPE public.org_role ADD VALUE IF NOT EXISTS 'org_member';
ALTER TYPE public.org_role ADD VALUE IF NOT EXISTS 'guest_reviewer';

-- 3. Organizations: support Companies, College Tech Clubs & Intercollege Councils
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS org_type TEXT NOT NULL DEFAULT 'company'
    CHECK (org_type IN ('company', 'college_club', 'intercollege_council')),
  ADD COLUMN IF NOT EXISTS college_name TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT;

-- 4. Departments / Branches / Clubs within an Organization
CREATE TABLE IF NOT EXISTS public.org_departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'department'
    CHECK (kind IN ('department', 'branch', 'club', 'squad')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, code)
);

ALTER TABLE public.org_members
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.org_departments(id) ON DELETE SET NULL;

-- 5. Intercollege Events, Hackathons & Team Registrations
ALTER TABLE public.tech_events
  ADD COLUMN IF NOT EXISTS event_kind TEXT NOT NULL DEFAULT 'workshop'
    CHECK (event_kind IN ('workshop', 'hackathon', 'coding_contest', 'tech_talk', 'club_meetup')),
  ADD COLUMN IF NOT EXISTS is_intercollege BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS college_name TEXT,
  ADD COLUMN IF NOT EXISTS max_team_size INTEGER NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS prize_pool TEXT;

CREATE TABLE IF NOT EXISTS public.event_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.tech_events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  team_name TEXT NOT NULL,
  college_name TEXT NOT NULL,
  team_members TEXT NOT NULL DEFAULT '',
  project_repo_url TEXT,
  status TEXT NOT NULL DEFAULT 'registered'
    CHECK (status IN ('registered', 'checked_in', 'submitted', 'winner')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, user_id)
);

-- 6. RBAC Helper Functions (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.is_platform_superadmin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND platform_role = 'superadmin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_verified_org_member(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_platform_superadmin()
    OR EXISTS (
      SELECT 1
      FROM public.org_members
      WHERE org_id = target_org_id
        AND user_id = auth.uid()
        AND verified = TRUE
    );
$$;

CREATE OR REPLACE FUNCTION public.is_org_superadmin(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_platform_superadmin()
    OR EXISTS (
      SELECT 1
      FROM public.org_members
      WHERE org_id = target_org_id
        AND user_id = auth.uid()
        AND verified = TRUE
        AND role::TEXT IN ('org_superadmin', 'owner')
    );
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_org_superadmin(target_org_id)
    OR EXISTS (
      SELECT 1
      FROM public.org_members
      WHERE org_id = target_org_id
        AND user_id = auth.uid()
        AND verified = TRUE
        AND role::TEXT IN ('org_admin', 'admin')
    );
$$;

CREATE OR REPLACE FUNCTION public.is_dept_or_branch_admin(
  target_org_id UUID,
  target_dept_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_org_admin(target_org_id)
    OR EXISTS (
      SELECT 1
      FROM public.org_members
      WHERE org_id = target_org_id
        AND user_id = auth.uid()
        AND verified = TRUE
        AND role::TEXT IN ('dept_branch_admin', 'manager')
        AND (target_dept_id IS NULL OR department_id = target_dept_id)
    );
$$;

CREATE OR REPLACE FUNCTION public.is_org_manager_or_admin(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_dept_or_branch_admin(target_org_id, NULL);
$$;

-- 7. RLS Policies for Departments, Tech Events, Event Registrations & Moderation Queue
ALTER TABLE public.org_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org_departments_select" ON public.org_departments;
CREATE POLICY "org_departments_select" ON public.org_departments
  FOR SELECT USING (public.is_verified_org_member(org_id));

DROP POLICY IF EXISTS "org_departments_manage" ON public.org_departments;
CREATE POLICY "org_departments_manage" ON public.org_departments
  FOR ALL USING (public.is_org_admin(org_id))
  WITH CHECK (public.is_org_admin(org_id));

DROP POLICY IF EXISTS "tech_events_select" ON public.tech_events;
CREATE POLICY "tech_events_select" ON public.tech_events
  FOR SELECT USING (
    (org_id IS NULL AND moderation_status = 'approved')
    OR (is_intercollege = TRUE AND moderation_status = 'approved')
    OR (org_id IS NOT NULL AND public.is_verified_org_member(org_id))
  );

DROP POLICY IF EXISTS "event_registrations_select" ON public.event_registrations;
CREATE POLICY "event_registrations_select" ON public.event_registrations
  FOR SELECT USING (
    user_id = auth.uid()
    OR public.is_platform_superadmin()
    OR EXISTS (
      SELECT 1 FROM public.tech_events te
      WHERE te.id = event_id
        AND (te.author_id = auth.uid() OR (te.org_id IS NOT NULL AND public.is_verified_org_member(te.org_id)))
    )
  );

DROP POLICY IF EXISTS "event_registrations_insert" ON public.event_registrations;
CREATE POLICY "event_registrations_insert" ON public.event_registrations
  FOR INSERT WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "event_registrations_update" ON public.event_registrations;
CREATE POLICY "event_registrations_update" ON public.event_registrations
  FOR UPDATE USING (
    user_id = auth.uid()
    OR public.is_platform_superadmin()
    OR EXISTS (
      SELECT 1 FROM public.tech_events te
      WHERE te.id = event_id
        AND (
          te.author_id = auth.uid()
          OR (te.org_id IS NOT NULL AND public.is_org_manager_or_admin(te.org_id))
        )
    )
  );

DROP POLICY IF EXISTS "moderation_queue_superadmin_all" ON public.moderation_queue;
CREATE POLICY "moderation_queue_superadmin_all" ON public.moderation_queue
  FOR ALL USING (public.is_platform_superadmin())
  WITH CHECK (public.is_platform_superadmin());

-- 8. Enable Realtime on channel_messages
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_messages;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
