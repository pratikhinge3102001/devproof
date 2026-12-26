"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ICONS } from "@/components/nav-icons";
import { getNavItems, getWorkspaceFromPath } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import type { CareerTrack } from "@/types/database";

interface MobileBottomNavProps {
  careerTrack: CareerTrack | null;
  username: string | null;
}

export function MobileBottomNav({ careerTrack, username }: MobileBottomNavProps) {
  const pathname = usePathname();
  const { mode, orgSlug } = getWorkspaceFromPath(pathname);
  const items = getNavItems(mode, careerTrack, orgSlug)
    .filter((i) => i.mobile)
    .slice(0, 4);

  const ProfileIcon = NAV_ICONS.profile;
  const profileHref = username ? `/u/${username}` : "/login";

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      aria-label="Mobile navigation"
    >
      <ul className="grid grid-cols-5">
        {items.map((item) => {
          const Icon = NAV_ICONS[item.icon];
          const active =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                className={cn(
                  "flex flex-col items-center gap-1 py-2 text-[11px]",
                  active ? "text-primary" : "text-muted-foreground"
                )}
              >
                <Icon className="h-5 w-5" />
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
        <li>
          <Link
            href={profileHref}
            className={cn(
              "flex flex-col items-center gap-1 py-2 text-[11px]",
              pathname.startsWith("/u/") || pathname === "/login"
                ? "text-primary"
                : "text-muted-foreground"
            )}
          >
            <ProfileIcon className="h-5 w-5" />
            <span>{username ? "Profile" : "Sign in"}</span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
