import type { CareerTrack } from "@/types/database";

export type WorkspaceMode = "public" | "org";

export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon:
    | "home"
    | "qa"
    | "mentorship"
    | "jobs"
    | "relay"
    | "events"
    | "channels"
    | "startup"
    | "campus"
    | "docs"
    | "standups"
    | "timesheets"
    | "rescue"
    | "til"
    | "kt"
    | "profile";
  /** Career tracks that must NOT see this item */
  hiddenFor?: CareerTrack[];
  /** Show in the 5-slot mobile bottom nav */
  mobile?: boolean;
}

const PUBLIC_NAV: NavItem[] = [
  { key: "home", label: "Home", href: "/", icon: "home", mobile: true },
  { key: "qa", label: "Q&A", href: "/qa", icon: "qa", mobile: true },
  { key: "mentorship", label: "Guidance", href: "/mentorship", icon: "mentorship", mobile: true },
  { key: "channels", label: "Channels", href: "/channels", icon: "channels", mobile: true },
  { key: "startup", label: "Startup Lab", href: "/startup-lab", icon: "startup" },
  { key: "campus", label: "Campus & Hacks", href: "/campus", icon: "campus" },
  { key: "events", label: "Events", href: "/events", icon: "events" },
  {
    key: "jobs",
    label: "LPA Jobs",
    href: "/jobs",
    icon: "jobs",
    hiddenFor: ["school_coder"],
  },
  {
    key: "relay",
    label: "Notice Relay",
    href: "/relay",
    icon: "relay",
    hiddenFor: ["school_coder", "college_student"],
  },
];

function orgNav(orgSlug: string): NavItem[] {
  const base = `/org/${orgSlug}`;
  return [
    { key: "docs", label: "Docs Hub", href: `${base}/docs`, icon: "docs", mobile: true },
    { key: "standups", label: "Standups", href: `${base}/standups`, icon: "standups", mobile: true },
    {
      key: "timesheets",
      label: "Timesheets",
      href: `${base}/timesheets`,
      icon: "timesheets",
      hiddenFor: ["school_coder"],
    },
    { key: "rescue", label: "PR/Bug Rescue", href: `${base}/rescue`, icon: "rescue", mobile: true },
    { key: "til", label: "TIL Logs", href: `${base}/til`, icon: "til", mobile: true },
    { key: "org_events", label: "Tech Sessions", href: `${base}/events`, icon: "events" },
    {
      key: "kt",
      label: "Zero-KT",
      href: `${base}/kt`,
      icon: "kt",
      hiddenFor: ["school_coder", "college_student"],
    },
  ];
}

/**
 * Role-based progressive UI: returns only the tabs relevant to the active
 * workspace + career track. Org Pods intentionally omit the public job boards
 * (they remain reachable via the Workspace Switcher).
 */
export function getNavItems(
  mode: WorkspaceMode,
  careerTrack: CareerTrack | null,
  orgSlug?: string | null
): NavItem[] {
  const items = mode === "org" && orgSlug ? orgNav(orgSlug) : PUBLIC_NAV;
  if (!careerTrack) return items;
  return items.filter((item) => !item.hiddenFor?.includes(careerTrack));
}

export function getWorkspaceFromPath(pathname: string): {
  mode: WorkspaceMode;
  orgSlug: string | null;
} {
  const match = pathname.match(/^\/org\/([a-z0-9-]+)/);
  if (match) return { mode: "org", orgSlug: match[1] };
  return { mode: "public", orgSlug: null };
}

export const CAREER_TRACK_LABELS: Record<CareerTrack, string> = {
  school_coder: "School Coder (Class 8–12)",
  college_student: "College Student",
  working_engineer: "Working Engineer",
  founder_cto: "Founder / CTO",
};
