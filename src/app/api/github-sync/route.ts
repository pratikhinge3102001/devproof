import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export type TimesheetCategory =
  | "Feature Dev"
  | "Bug Fix"
  | "PR Review"
  | "KT / Architecture";

export interface GitHubActivityItem {
  id: string;
  repo: string;
  type: "commit" | "pull_request" | "pr_review";
  title: string;
  url: string;
  category: TimesheetCategory;
  estimatedHours: number;
  createdAt: string;
}

function classifyCategory(title: string, eventType: string): TimesheetCategory {
  const lower = title.toLowerCase();
  if (eventType === "PullRequestReviewEvent") return "PR Review";
  if (/\b(fix|bug|hotfix|patch|crash|regression|error)\b/.test(lower)) {
    return "Bug Fix";
  }
  if (/\b(doc|readme|adr|rfc|kt|handover|arch|refactor|chore)\b/.test(lower)) {
    return "KT / Architecture";
  }
  return "Feature Dev";
}

interface GitHubEvent {
  id: string;
  type: string;
  repo: { name: string };
  created_at: string;
  payload?: {
    commits?: Array<{ sha: string; message: string }>;
    pull_request?: { title?: string; html_url?: string; number?: number };
  };
}

/**
 * Read-Only GitHub Overlay:
 * Fetches ONLY commit/PR metadata & URLs (never clones or stores source code)
 * to auto-populate daily standups and timesheet categories.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("github_username")
    .eq("id", session.user.id)
    .maybeSingle();

  const queryUser = request.nextUrl.searchParams.get("username")?.trim();
  const githubUsername = queryUser || profile?.github_username;

  if (!githubUsername) {
    return NextResponse.json(
      {
        error:
          "No GitHub username linked to your profile. Sign in with GitHub or pass ?username=<handle>.",
      },
      { status: 400 }
    );
  }

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "DevProof-ReadOnly-Overlay",
  };

  if (session.provider_token) {
    headers.Authorization = `Bearer ${session.provider_token}`;
  }

  try {
    const res = await fetch(
      `https://api.github.com/users/${encodeURIComponent(githubUsername)}/events?per_page=25`,
      { headers, next: { revalidate: 60 } }
    );

    if (!res.ok) {
      return NextResponse.json(
        { error: `GitHub API returned ${res.status}` },
        { status: res.status === 404 ? 404 : 502 }
      );
    }

    const events = (await res.json()) as GitHubEvent[];
    const items: GitHubActivityItem[] = [];

    for (const ev of events) {
      if (ev.type === "PushEvent" && ev.payload?.commits) {
        for (const c of ev.payload.commits.slice(0, 3)) {
          const firstLine = c.message.split("\n")[0].slice(0, 140);
          items.push({
            id: `${ev.id}-${c.sha.slice(0, 7)}`,
            repo: ev.repo.name,
            type: "commit",
            title: firstLine,
            url: `https://github.com/${ev.repo.name}/commit/${c.sha}`,
            category: classifyCategory(firstLine, ev.type),
            estimatedHours: 1.5,
            createdAt: ev.created_at,
          });
        }
      } else if (
        (ev.type === "PullRequestEvent" || ev.type === "PullRequestReviewEvent") &&
        ev.payload?.pull_request
      ) {
        const pr = ev.payload.pull_request;
        const title = pr.title ?? `PR #${pr.number ?? ""}`;
        items.push({
          id: ev.id,
          repo: ev.repo.name,
          type: ev.type === "PullRequestReviewEvent" ? "pr_review" : "pull_request",
          title,
          url: pr.html_url ?? `https://github.com/${ev.repo.name}`,
          category: classifyCategory(title, ev.type),
          estimatedHours: ev.type === "PullRequestReviewEvent" ? 0.5 : 2,
          createdAt: ev.created_at,
        });
      }
    }

    const standupDraft = items
      .slice(0, 6)
      .map((i) => `- [${i.category}] ${i.title} (${i.repo})`)
      .join("\n");

    return NextResponse.json({
      githubUsername,
      count: items.length,
      items: items.slice(0, 15),
      standupDraft,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "GitHub sync failed" },
      { status: 500 }
    );
  }
}
