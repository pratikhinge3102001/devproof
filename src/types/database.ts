export type CareerTrack =
  | "school_coder"
  | "college_student"
  | "working_engineer"
  | "founder_cto";

export type ProofEntryType =
  | "qa_solution"
  | "til"
  | "blueprint"
  | "doc"
  | "external_doc"
  | "standup"
  | "timesheet"
  | "autopsy";

export type TicketType = "mentorship" | "pr_review" | "bug_rescue" | "unblock";

export type TicketUrgency = "low" | "normal" | "high" | "critical";

export type TicketStatus = "open" | "claimed" | "resolved" | "closed";

export type RelayType = "job" | "stealth_signal" | "official_backfill";

export type ModerationStatus =
  | "approved"
  | "pending_async"
  | "blocked_offtopic"
  | "blocked_unsafe";

export type PlatformRole = "user" | "moderator" | "superadmin";

export type OrgRole =
  | "org_superadmin"
  | "org_admin"
  | "dept_branch_admin"
  | "manager"
  | "mentor"
  | "org_member"
  | "guest_reviewer"
  // Legacy aliases retained for backwards compatibility
  | "owner"
  | "admin"
  | "member";

export type OrgType = "company" | "college_club" | "intercollege_council";

export type EventKind =
  | "workshop"
  | "hackathon"
  | "coding_contest"
  | "tech_talk"
  | "club_meetup";

export interface Profile {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  github_username: string | null;
  career_track: CareerTrack;
  platform_role?: PlatformRole;
  bio: string | null;
  stack_tags: string[];
  code_karma: number;
  dms_enabled: boolean;
  last_working_day: string | null;
  created_at: string;
  updated_at: string;
}

export interface Organization {
  id: string;
  slug: string;
  name: string;
  domain: string;
  org_type: OrgType;
  college_name: string | null;
  city: string | null;
  byok_provider: "gemini" | "groq" | null;
  byok_api_key_encrypted: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface OrgMembership {
  id: string;
  org_id: string;
  user_id: string;
  work_email: string;
  role: OrgRole;
  department_id?: string | null;
  verified: boolean;
  verified_at: string | null;
  departed: boolean;
  last_working_day: string | null;
  organization?: Pick<Organization, "id" | "slug" | "name" | "domain">;
}

export interface ProofEntry {
  id: string;
  org_id: string | null;
  author_id: string;
  entry_type: ProofEntryType;
  title: string;
  summary: string;
  body_storage_path: string | null;
  body_excerpt: string | null;
  proof_url: string | null;
  external_doc_url: string | null;
  stack_tags: string[];
  version_tag: string | null;
  karma_count: number;
  moderation_status: ModerationStatus;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface HelpTicket {
  id: string;
  org_id: string | null;
  author_id: string;
  ticket_type: TicketType;
  title: string;
  context_url: string;
  what_i_tried: string;
  specific_question: string;
  stack_tags: string[];
  urgency: TicketUrgency;
  status: TicketStatus;
  claimed_by: string | null;
  resolved_by: string | null;
  resolution_proof_entry_id: string | null;
  karma_bounty: number;
  moderation_status: ModerationStatus;
  created_at: string;
  updated_at: string;
}

export interface RoleRelay {
  id: string;
  org_id: string | null;
  author_id: string;
  relay_type: RelayType;
  title: string;
  company_name: string | null;
  location: string | null;
  remote_policy: "remote" | "hybrid" | "onsite" | null;
  min_lpa: number | null;
  max_lpa: number | null;
  stack_tags: string[];
  notice_days: number | null;
  last_working_day: string | null;
  stealth_mode: boolean;
  manager_approved: boolean;
  manager_id: string | null;
  apply_url: string | null;
  description_summary: string;
  status: "active" | "filled" | "closed";
  moderation_status: ModerationStatus;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceContextData {
  profile: Profile | null;
  organizations: Array<{
    id: string;
    slug: string;
    name: string;
    domain: string;
    role: OrgRole;
  }>;
}
