"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ICONS } from "@/components/nav-icons";
import { getNavItems, getWorkspaceFromPath } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import type { CareerTrack } from "@/types/database";

export function DesktopSidebar({ careerTrack }: { careerTrack: CareerTrack | null }) {
  const pathname = usePathname();
  const { mode, orgSlug } = getWorkspaceFromPath(pathname);
  const items = getNavItems(mode, careerTrack, orgSlug);

  return (
    <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-56 shrink-0 border-r p-3 md:block">
      <p className="px-2 pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {mode === "org" ? "Engineering OS" : "Public Hub"}
      </p>
      <ul className="space-y-1">
        {items.map((item) => {
          const Icon = NAV_ICONS[item.icon];
          const active =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
                  active
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
