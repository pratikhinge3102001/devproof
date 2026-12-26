"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Building2, Check, ChevronsUpDown, Globe2, Plus, Briefcase, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getWorkspaceFromPath } from "@/lib/navigation";
import type { CareerTrack, WorkspaceContextData } from "@/types/database";

interface WorkspaceSwitcherProps {
  organizations: WorkspaceContextData["organizations"];
  careerTrack: CareerTrack | null;
  isSignedIn: boolean;
}

export function WorkspaceSwitcher({
  organizations,
  careerTrack,
  isSignedIn,
}: WorkspaceSwitcherProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { mode, orgSlug } = getWorkspaceFromPath(pathname);
  const activeOrg = organizations.find((o) => o.slug === orgSlug);
  const label = mode === "org" ? activeOrg?.name ?? orgSlug ?? "Org Pod" : "Public Hub";
  const showCareerBoards = careerTrack !== "school_coder";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="w-full max-w-[220px] justify-between"
          aria-label="Switch workspace"
        >
          <span className="flex min-w-0 items-center gap-2">
            {mode === "org" ? (
              <Building2 className="text-amber-500" />
            ) : (
              <Globe2 className="text-primary" />
            )}
            <span className="truncate">{label}</span>
          </span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Global Network</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => router.push("/")}>
          <Globe2 className="text-primary" />
          <span className="flex-1">Public Hub</span>
          {mode === "public" && <Check />}
        </DropdownMenuItem>

        {/* Org Pods collapse public career boards inside the switcher */}
        {mode === "org" && showCareerBoards && (
          <>
            <DropdownMenuItem onSelect={() => router.push("/jobs")}>
              <Briefcase />
              <span>Transparent LPA Jobs</span>
            </DropdownMenuItem>
            {careerTrack !== "college_student" && (
              <DropdownMenuItem onSelect={() => router.push("/relay")}>
                <Radio />
                <span>Notice Period Relay</span>
              </DropdownMenuItem>
            )}
          </>
        )}

        <DropdownMenuSeparator />
        <DropdownMenuLabel>Private Org Pods</DropdownMenuLabel>
        {organizations.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            No verified organizations yet.
          </p>
        )}
        {organizations.map((org) => (
          <DropdownMenuItem
            key={org.id}
            onSelect={() => router.push(`/org/${org.slug}/docs`)}
          >
            <Building2 className="text-amber-500" />
            <span className="flex-1 truncate">{org.name}</span>
            {orgSlug === org.slug && <Check />}
          </DropdownMenuItem>
        ))}
        {isSignedIn && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/org/join">
                <Plus />
                <span>Join with work email</span>
              </Link>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
