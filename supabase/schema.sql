-- ============================================================================
-- DevProof — Full-Stack Serverless PWA Database Schema (Supabase PostgreSQL)
-- Optimized for Free Tier ($0 / ₹0):
--   * halfvec(768) 16-bit float embeddings (2x-4x smaller than vector(1536))
--   * Blob offload to Supabase Storage (Markdown bodies, KT packets, .ics)
--   * Strict RLS isolation between Global Public Hub (org_id IS NULL)
--     and Private Organization Pods (org_id = UUID)
-- ============================================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Custom Enums
DO $$ BEGIN
  CREATE TYPE public.career_track AS ENUM (
    'school_coder',
    'college_student',
    'working_engineer',
    'founder_cto'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.proof_entry_type AS ENUM (
    'qa_solution',
    'til',
    'blueprint',
    'doc',
    'external_doc',
    'standup',
    'timesheet',
    'autopsy'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ticket_type AS ENUM (
    'mentorship',
    'pr_review',
    'bug_rescue',
    'unblock'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ticket_urgency AS ENUM (
    'low',
    'normal',
    'high',
    'critical'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ticket_status AS ENUM (
    'open',
    'claimed',
    'resolved',
    'closed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.relay_type AS ENUM (
    'job',
    'stealth_signal',
    'official_backfill'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.moderation_status AS ENUM (
    'approved',
    'pending_async',
    'blocked_offtopic',
    'blocked_unsafe'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.org_role AS ENUM (
    'member',
    'manager',
    'admin',
    'owner'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- 3. Core Identity & Organization Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL,
  full_name TEXT,
  avatar_url TEXT,
  github_username TEXT,
  career_track public.career_track NOT NULL DEFAULT 'working_engineer',
  bio TEXT,
  stack_tags TEXT[] NOT NULL DEFAULT '{}',
  code_karma INTEGER NOT NULL DEFAULT 0 CHECK (code_karma >= 0),
  dms_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_working_day DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT school_coder_no_dms CHECK (
    career_track <> 'school_coder' OR dms_enabled = FALSE
  )
);

CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  name TEXT NOT NULL,
  domain TEXT NOT NULL,
  org_type TEXT NOT NULL DEFAULT 'company' CHECK (org_type IN ('company', 'college_club', 'intercollege_council')),
  college_name TEXT,
  city TEXT,
  byok_provider TEXT CHECK (byok_provider IN ('gemini', 'groq')),
  byok_api_key_encrypted TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.org_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  work_email TEXT NOT NULL,
  role public.org_role NOT NULL DEFAULT 'member',
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  departed BOOLEAN NOT NULL DEFAULT FALSE,
  last_working_day DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.org_email_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  work_email TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 4. Unified Primitive #1: proof_entries
-- Powers: Q&A Solutions, Internal TIL, Blueprints, Docs/External Docs,
--         Standups, Timesheets, Architecture Autopsies
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.proof_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  entry_type public.proof_entry_type NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  body_storage_path TEXT,
  body_excerpt TEXT CHECK (char_length(body_excerpt) <= 2400),
  proof_url TEXT,
  external_doc_url TEXT,
  stack_tags TEXT[] NOT NULL DEFAULT '{}',
  version_tag TEXT,
  karma_count INTEGER NOT NULL DEFAULT 0 CHECK (karma_count >= 0),
  moderation_status public.moderation_status NOT NULL DEFAULT 'approved',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  embedding halfvec(768),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Multi-sign-off ("Works on My Machine ✓") & Code Karma verification records
CREATE TABLE IF NOT EXISTS public.proof_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id UUID NOT NULL REFERENCES public.proof_entries(id) ON DELETE CASCADE,
  org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  version_tag TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (entry_id, user_id)
);

-- ============================================================================
-- 5. Unified Primitive #2: help_tickets
-- Powers: Student Guidance, Internal PR Review Queue, Bug Rescue, 15m Unblock
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.help_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ticket_type public.ticket_type NOT NULL,
  title TEXT NOT NULL,
  context_url TEXT NOT NULL,
  what_i_tried TEXT NOT NULL,
  specific_question TEXT NOT NULL,
  stack_tags TEXT[] NOT NULL DEFAULT '{}',
  urgency public.ticket_urgency NOT NULL DEFAULT 'normal',
  status public.ticket_status NOT NULL DEFAULT 'open',
  claimed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolution_proof_entry_id UUID REFERENCES public.proof_entries(id) ON DELETE SET NULL,
  karma_bounty INTEGER NOT NULL DEFAULT 10 CHECK (karma_bounty >= 0),
  moderation_status public.moderation_status NOT NULL DEFAULT 'approved',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 6. Unified Primitive #3: role_relays
-- Powers: Transparent LPA Jobs, Stealth Notice Relay, Official Backfill Relay
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.role_relays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  relay_type public.relay_type NOT NULL,
  title TEXT NOT NULL,
  company_name TEXT,
  location TEXT,
  remote_policy TEXT CHECK (remote_policy IN ('remote', 'hybrid', 'onsite')),
  min_lpa NUMERIC(6,2) CHECK (min_lpa IS NULL OR min_lpa >= 0),
  max_lpa NUMERIC(6,2) CHECK (max_lpa IS NULL OR (min_lpa IS NULL OR max_lpa >= min_lpa)),
  stack_tags TEXT[] NOT NULL DEFAULT '{}',
  notice_days INTEGER CHECK (notice_days IS NULL OR notice_days >= 0),
  last_working_day DATE,
  stealth_mode BOOLEAN NOT NULL DEFAULT FALSE,
  manager_approved BOOLEAN NOT NULL DEFAULT FALSE,
  manager_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  apply_url TEXT,
  description_summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'filled', 'closed')),
  moderation_status public.moderation_status NOT NULL DEFAULT 'approved',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.role_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  relay_id UUID NOT NULL REFERENCES public.role_relays(id) ON DELETE CASCADE,
  applicant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  proof_packet_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  proof_packet_storage_path TEXT,
  stack_match_pct INTEGER CHECK (stack_match_pct BETWEEN 0 AND 100),
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'reviewed', 'shortlisted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (relay_id, applicant_id)
);

-- ============================================================================
-- 7. Supporting Tables (Zero-KT Handover, Events, Channels, Async Moderation)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.kt_handover_packets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  departing_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  manager_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  packet_storage_path TEXT,
  audit_certificate_storage_path TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'certified')),
  certified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.kt_signoff_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  packet_id UUID NOT NULL REFERENCES public.kt_handover_packets(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  owner_successor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  signed_off BOOLEAN NOT NULL DEFAULT FALSE,
  signed_off_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tech_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  event_kind TEXT NOT NULL DEFAULT 'workshop' CHECK (event_kind IN ('workshop', 'hackathon', 'coding_contest', 'tech_talk', 'club_meetup')),
  is_intercollege BOOLEAN NOT NULL DEFAULT FALSE,
  college_name TEXT,
  max_team_size INTEGER NOT NULL DEFAULT 4 CHECK (max_team_size BETWEEN 1 AND 10),
  prize_pool TEXT,
  event_url TEXT NOT NULL,
  ics_storage_path TEXT,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  location_label TEXT NOT NULL DEFAULT 'Online',
  stack_tags TEXT[] NOT NULL DEFAULT '{}',
  moderation_status public.moderation_status NOT NULL DEFAULT 'approved',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.event_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.tech_events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  team_name TEXT NOT NULL,
  college_name TEXT NOT NULL,
  team_members TEXT NOT NULL DEFAULT '',
  project_repo_url TEXT,
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'checked_in', 'submitted', 'winner')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE NULLS NOT DISTINCT (org_id, slug)
);

CREATE TABLE IF NOT EXISTS public.channel_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(content) <= 2000),
  proof_url TEXT,
  moderation_status public.moderation_status NOT NULL DEFAULT 'approved',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.moderation_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_table TEXT NOT NULL,
  target_id UUID,
  content_snippet TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'rate_limited_fallback',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

-- ============================================================================
-- 8. Indexes (including halfvec(768) HNSW cosine similarity index)
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_org_members_user_verified
  ON public.org_members (user_id, org_id)
  WHERE verified = TRUE;

CREATE INDEX IF NOT EXISTS idx_proof_entries_org_type_created
  ON public.proof_entries (org_id, entry_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_proof_entries_public_created
  ON public.proof_entries (created_at DESC)
  WHERE org_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_proof_entries_stack_tags
  ON public.proof_entries USING GIN (stack_tags);

CREATE INDEX IF NOT EXISTS idx_proof_entries_embedding_hnsw
  ON public.proof_entries USING hnsw (embedding halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_help_tickets_org_status_created
  ON public.help_tickets (org_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_help_tickets_stack_tags
  ON public.help_tickets USING GIN (stack_tags);

CREATE INDEX IF NOT EXISTS idx_role_relays_org_type_status
  ON public.role_relays (org_id, relay_type, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_channel_messages_channel_created
  ON public.channel_messages (channel_id, created_at DESC);

-- ============================================================================
-- 9. Security Helper Functions & Triggers
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_verified_org_member(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.org_members
    WHERE org_id = target_org_id
      AND user_id = auth.uid()
      AND verified = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_org_manager_or_admin(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.org_members
    WHERE org_id = target_org_id
      AND user_id = auth.uid()
      AND verified = TRUE
      AND role IN ('manager', 'admin', 'owner')
  );
$$;

-- Keep-alive RPC used by /api/health
CREATE OR REPLACE FUNCTION public.health_check()
RETURNS INTEGER
LANGUAGE SQL
STABLE
AS $$
  SELECT 1;
$$;

-- Semantic Search RPC using halfvec(768) with strict workspace isolation
CREATE OR REPLACE FUNCTION public.search_proof_entries(
  query_embedding halfvec(768),
  target_org_id UUID DEFAULT NULL,
  match_threshold FLOAT DEFAULT 0.45,
  match_count INT DEFAULT 10,
  filter_entry_types public.proof_entry_type[] DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  org_id UUID,
  author_id UUID,
  entry_type public.proof_entry_type,
  title TEXT,
  summary TEXT,
  body_storage_path TEXT,
  proof_url TEXT,
  external_doc_url TEXT,
  stack_tags TEXT[],
  version_tag TEXT,
  karma_count INTEGER,
  created_at TIMESTAMPTZ,
  similarity FLOAT
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF target_org_id IS NOT NULL AND NOT public.is_verified_org_member(target_org_id) THEN
    RAISE EXCEPTION 'Access denied: not a verified member of target organization';
  END IF;

  RETURN QUERY
  SELECT
    pe.id,
    pe.org_id,
    pe.author_id,
    pe.entry_type,
    pe.title,
    pe.summary,
    pe.body_storage_path,
    pe.proof_url,
    pe.external_doc_url,
    pe.stack_tags,
    pe.version_tag,
    pe.karma_count,
    pe.created_at,
    (1 - (pe.embedding <=> query_embedding))::FLOAT AS similarity
  FROM public.proof_entries pe
  WHERE pe.embedding IS NOT NULL
    AND pe.moderation_status = 'approved'
    AND (
      (target_org_id IS NULL AND pe.org_id IS NULL)
      OR (target_org_id IS NOT NULL AND pe.org_id = target_org_id)
    )
    AND (filter_entry_types IS NULL OR pe.entry_type = ANY(filter_entry_types))
    AND (1 - (pe.embedding <=> query_embedding)) >= match_threshold
  ORDER BY pe.embedding <=> query_embedding ASC
  LIMIT GREATEST(1, LEAST(match_count, 50));
END;
$$;

-- Updated-at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- Enforce School Coder safety rule (disable unsolicited 1-on-1 DMs)
CREATE OR REPLACE FUNCTION public.enforce_school_coder_safety()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.career_track = 'school_coder' THEN
    NEW.dms_enabled = FALSE;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_school_coder_safety ON public.profiles;
CREATE TRIGGER trg_profiles_school_coder_safety
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_school_coder_safety();

-- Auto-create profile when a user signs in via GitHub/Google OAuth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  base_username TEXT;
  final_username TEXT;
BEGIN
  base_username := LOWER(
    REGEXP_REPLACE(
      COALESCE(
        NEW.raw_user_meta_data->>'user_name',
        NEW.raw_user_meta_data->>'preferred_username',
        SPLIT_PART(COALESCE(NEW.email, 'dev'), '@', 1)
      ),
      '[^a-z0-9_-]',
      '',
      'g'
    )
  );

  IF char_length(base_username) < 2 THEN
    base_username := 'dev';
  END IF;

  final_username := base_username || '-' || SUBSTR(NEW.id::TEXT, 1, 6);

  INSERT INTO public.profiles (id, username, full_name, avatar_url, github_username)
  VALUES (
    NEW.id,
    final_username,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', final_username),
    NEW.raw_user_meta_data->>'avatar_url',
    NEW.raw_user_meta_data->>'user_name'
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Attach updated_at triggers
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_organizations_updated_at ON public.organizations;
CREATE TRIGGER trg_organizations_updated_at BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_org_members_updated_at ON public.org_members;
CREATE TRIGGER trg_org_members_updated_at BEFORE UPDATE ON public.org_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_proof_entries_updated_at ON public.proof_entries;
CREATE TRIGGER trg_proof_entries_updated_at BEFORE UPDATE ON public.proof_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_help_tickets_updated_at ON public.help_tickets;
CREATE TRIGGER trg_help_tickets_updated_at BEFORE UPDATE ON public.help_tickets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_role_relays_updated_at ON public.role_relays;
CREATE TRIGGER trg_role_relays_updated_at BEFORE UPDATE ON public.role_relays
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_kt_handover_packets_updated_at ON public.kt_handover_packets;
CREATE TRIGGER trg_kt_handover_packets_updated_at BEFORE UPDATE ON public.kt_handover_packets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Atomic Code Karma awards on "Works on My Machine ✓" verification
CREATE OR REPLACE FUNCTION public.award_karma_on_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  entry_author UUID;
BEGIN
  SELECT author_id INTO entry_author
  FROM public.proof_entries
  WHERE id = NEW.entry_id;

  UPDATE public.proof_entries
  SET karma_count = karma_count + 1
  WHERE id = NEW.entry_id;

  IF entry_author IS NOT NULL AND entry_author <> NEW.user_id THEN
    UPDATE public.profiles
    SET code_karma = code_karma + 10
    WHERE id = entry_author;
  END IF;

  UPDATE public.profiles
  SET code_karma = code_karma + 2
  WHERE id = NEW.user_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proof_verifications_award_karma ON public.proof_verifications;
CREATE TRIGGER trg_proof_verifications_award_karma
  AFTER INSERT ON public.proof_verifications
  FOR EACH ROW EXECUTE FUNCTION public.award_karma_on_verification();

-- Atomic Code Karma bounty award when a help_ticket is resolved
CREATE OR REPLACE FUNCTION public.award_karma_on_ticket_resolved()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status <> 'resolved'
     AND NEW.status = 'resolved'
     AND NEW.resolved_by IS NOT NULL
     AND NEW.resolved_by <> NEW.author_id THEN
    UPDATE public.profiles
    SET code_karma = code_karma + GREATEST(0, NEW.karma_bounty)
    WHERE id = NEW.resolved_by;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_help_tickets_award_karma ON public.help_tickets;
CREATE TRIGGER trg_help_tickets_award_karma
  AFTER UPDATE ON public.help_tickets
  FOR EACH ROW EXECUTE FUNCTION public.award_karma_on_ticket_resolved();

-- ============================================================================
-- 10. Strict Row-Level Security (RLS) Policies
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_email_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proof_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proof_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.help_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_relays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kt_handover_packets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kt_signoff_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tech_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_queue ENABLE ROW LEVEL SECURITY;

-- Profiles: public read (for /u/[username]), self update
CREATE POLICY "profiles_select_public" ON public.profiles
  FOR SELECT USING (TRUE);

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Organizations: visible only to verified members or creator
CREATE POLICY "orgs_select_members" ON public.organizations
  FOR SELECT USING (
    created_by = auth.uid() OR public.is_verified_org_member(id)
  );

CREATE POLICY "orgs_insert_authenticated" ON public.organizations
  FOR INSERT WITH CHECK (auth.uid() = created_by);

CREATE POLICY "orgs_update_admins" ON public.organizations
  FOR UPDATE USING (public.is_org_manager_or_admin(id))
  WITH CHECK (public.is_org_manager_or_admin(id));

-- Org Members: users see their own rows or verified members of their orgs
CREATE POLICY "org_members_select" ON public.org_members
  FOR SELECT USING (
    user_id = auth.uid() OR public.is_verified_org_member(org_id)
  );

CREATE POLICY "org_members_insert_self" ON public.org_members
  FOR INSERT WITH CHECK (user_id = auth.uid() AND verified = FALSE);

CREATE POLICY "org_members_update_admin" ON public.org_members
  FOR UPDATE USING (public.is_org_manager_or_admin(org_id));

-- Org Email OTPs: no direct client access (managed via server service role)
CREATE POLICY "org_email_otps_deny_all" ON public.org_email_otps
  FOR ALL USING (FALSE);

-- Proof Entries: strict Public (org_id IS NULL) vs Private Org isolation
CREATE POLICY "proof_entries_select" ON public.proof_entries
  FOR SELECT USING (
    (org_id IS NULL AND moderation_status = 'approved')
    OR (org_id IS NULL AND author_id = auth.uid())
    OR (org_id IS NOT NULL AND public.is_verified_org_member(org_id))
  );

CREATE POLICY "proof_entries_insert" ON public.proof_entries
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND (
      org_id IS NULL
      OR public.is_verified_org_member(org_id)
    )
  );

CREATE POLICY "proof_entries_update_own" ON public.proof_entries
  FOR UPDATE USING (
    author_id = auth.uid()
    AND (org_id IS NULL OR public.is_verified_org_member(org_id))
  );

CREATE POLICY "proof_entries_delete_own" ON public.proof_entries
  FOR DELETE USING (author_id = auth.uid());

-- Proof Verifications
CREATE POLICY "proof_verifications_select" ON public.proof_verifications
  FOR SELECT USING (
    org_id IS NULL OR public.is_verified_org_member(org_id)
  );

CREATE POLICY "proof_verifications_insert" ON public.proof_verifications
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND (org_id IS NULL OR public.is_verified_org_member(org_id))
  );

-- Help Tickets: strict Public vs Private Org isolation
CREATE POLICY "help_tickets_select" ON public.help_tickets
  FOR SELECT USING (
    (org_id IS NULL AND moderation_status = 'approved')
    OR (org_id IS NULL AND author_id = auth.uid())
    OR (org_id IS NOT NULL AND public.is_verified_org_member(org_id))
  );

CREATE POLICY "help_tickets_insert" ON public.help_tickets
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND (org_id IS NULL OR public.is_verified_org_member(org_id))
  );

CREATE POLICY "help_tickets_update" ON public.help_tickets
  FOR UPDATE USING (
    (org_id IS NULL AND (author_id = auth.uid() OR claimed_by = auth.uid() OR claimed_by IS NULL))
    OR (org_id IS NOT NULL AND public.is_verified_org_member(org_id))
  );

-- Role Relays: strict Public vs Private Org isolation
CREATE POLICY "role_relays_select" ON public.role_relays
  FOR SELECT USING (
    (org_id IS NULL AND moderation_status = 'approved')
    OR (org_id IS NULL AND author_id = auth.uid())
    OR (org_id IS NOT NULL AND public.is_verified_org_member(org_id))
  );

CREATE POLICY "role_relays_insert" ON public.role_relays
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND (org_id IS NULL OR public.is_verified_org_member(org_id))
  );

CREATE POLICY "role_relays_update" ON public.role_relays
  FOR UPDATE USING (
    author_id = auth.uid()
    OR (org_id IS NOT NULL AND public.is_org_manager_or_admin(org_id))
  );

-- Role Applications
CREATE POLICY "role_applications_select" ON public.role_applications
  FOR SELECT USING (
    applicant_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.role_relays rr
      WHERE rr.id = relay_id AND rr.author_id = auth.uid()
    )
  );

CREATE POLICY "role_applications_insert" ON public.role_applications
  FOR INSERT WITH CHECK (applicant_id = auth.uid());

-- KT Handover Packets & Sign-Off Items (strictly private org only)
CREATE POLICY "kt_packets_select_org" ON public.kt_handover_packets
  FOR SELECT USING (public.is_verified_org_member(org_id));

CREATE POLICY "kt_packets_insert_org" ON public.kt_handover_packets
  FOR INSERT WITH CHECK (public.is_verified_org_member(org_id));

CREATE POLICY "kt_packets_update_org" ON public.kt_handover_packets
  FOR UPDATE USING (
    departing_user_id = auth.uid() OR public.is_org_manager_or_admin(org_id)
  );

CREATE POLICY "kt_signoffs_select_org" ON public.kt_signoff_items
  FOR SELECT USING (public.is_verified_org_member(org_id));

CREATE POLICY "kt_signoffs_write_org" ON public.kt_signoff_items
  FOR ALL USING (public.is_verified_org_member(org_id))
  WITH CHECK (public.is_verified_org_member(org_id));

-- Tech Events (public, intercollege open events, or private org sessions)
CREATE POLICY "tech_events_select" ON public.tech_events
  FOR SELECT USING (
    (org_id IS NULL AND moderation_status = 'approved')
    OR (is_intercollege = TRUE AND moderation_status = 'approved')
    OR (org_id IS NOT NULL AND public.is_verified_org_member(org_id))
  );

CREATE POLICY "tech_events_insert" ON public.tech_events
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND (org_id IS NULL OR public.is_verified_org_member(org_id))
  );

-- Event Registrations (students register for hackathons/club events; organizers manage status)
CREATE POLICY "event_registrations_select" ON public.event_registrations
  FOR SELECT USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.tech_events te
      WHERE te.id = event_id
        AND (te.author_id = auth.uid() OR (te.org_id IS NOT NULL AND public.is_verified_org_member(te.org_id)))
    )
  );

CREATE POLICY "event_registrations_insert" ON public.event_registrations
  FOR INSERT WITH CHECK (user_id = auth.uid());

CREATE POLICY "event_registrations_update" ON public.event_registrations
  FOR UPDATE USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.tech_events te
      WHERE te.id = event_id
        AND (te.author_id = auth.uid() OR (te.org_id IS NOT NULL AND public.is_verified_org_member(te.org_id)))
    )
  );

-- Channels & Messages
CREATE POLICY "channels_select" ON public.channels
  FOR SELECT USING (
    org_id IS NULL OR public.is_verified_org_member(org_id)
  );

CREATE POLICY "channel_messages_select" ON public.channel_messages
  FOR SELECT USING (
    (org_id IS NULL AND moderation_status = 'approved')
    OR (org_id IS NOT NULL AND public.is_verified_org_member(org_id))
  );

CREATE POLICY "channel_messages_insert" ON public.channel_messages
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND (org_id IS NULL OR public.is_verified_org_member(org_id))
  );

-- Moderation Queue (own read only; service role writes/processes)
CREATE POLICY "moderation_queue_select_own" ON public.moderation_queue
  FOR SELECT USING (user_id = auth.uid());

-- ============================================================================
-- 11. Seed Default Public Stack Channels
-- ============================================================================

INSERT INTO public.channels (org_id, slug, name, description)
VALUES
  (NULL, 'react-nextjs', '#react-nextjs', 'React 19, Next.js App Router, Server Actions, and frontend architecture'),
  (NULL, 'dotnet-backend', '#dotnet-backend', '.NET, C#, ASP.NET Core, Entity Framework, and backend APIs'),
  (NULL, 'system-design', '#system-design', 'Distributed systems, scaling, databases, and architecture autopsies'),
  (NULL, 'pune-tech', '#pune-tech', 'Pune engineering community, meetups, and tech careers'),
  (NULL, 'bengaluru-tech', '#bengaluru-tech', 'Bengaluru engineering community, startups, and tech events')
ON CONFLICT DO NOTHING;

-- ============================================================================
-- 12. Storage Bucket for Blob Offload (Markdown bodies, KT packets, .ics)
-- ============================================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('devproof-blobs', 'devproof-blobs', FALSE)
ON CONFLICT (id) DO NOTHING;

-- Public blobs live under path: public/<user_id>/<filename>
-- Private org blobs live under path: org/<org_id>/<filename>
CREATE POLICY "blobs_read_isolated" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'devproof-blobs'
    AND (
      (storage.foldername(name))[1] = 'public'
      OR (
        (storage.foldername(name))[1] = 'org'
        AND public.is_verified_org_member(((storage.foldername(name))[2])::UUID)
      )
    )
  );

-- Enable Realtime for live stack channels
CREATE POLICY "blobs_insert_isolated" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'devproof-blobs'
    AND auth.uid() IS NOT NULL
    AND (
      (
        (storage.foldername(name))[1] = 'public'
        AND (storage.foldername(name))[2] = auth.uid()::TEXT
      )
      OR (
        (storage.foldername(name))[1] = 'org'
        AND public.is_verified_org_member(((storage.foldername(name))[2])::UUID)
      )
    )
  );

-- Enable Realtime for live stack channels
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_messages;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
