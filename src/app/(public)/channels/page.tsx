import type { Metadata } from "next";
import Link from "next/link";
import { Hash } from "lucide-react";
import {
  RealtimeChannelChat,
  type ChannelItem,
  type ChannelMessageItem,
} from "@/components/RealtimeChannelChat";
import { Card, CardContent } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { getWorkspaceContext } from "@/lib/workspace";

export const metadata: Metadata = {
  title: "Realtime Stack Channels",
};

export const dynamic = "force-dynamic";

interface ChannelsPageProps {
  searchParams: Promise<{ c?: string }>;
}

const FALLBACK_CHANNELS: ChannelItem[] = [
  {
    id: "fallback-react-nextjs",
    slug: "react-nextjs",
    name: "#react-nextjs",
    description: "React 19, Next.js App Router, Server Actions, and frontend architecture",
  },
  {
    id: "fallback-dotnet-backend",
    slug: "dotnet-backend",
    name: "#dotnet-backend",
    description: ".NET, C#, ASP.NET Core, Entity Framework, and backend APIs",
  },
  {
    id: "fallback-system-design",
    slug: "system-design",
    name: "#system-design",
    description: "Distributed systems, scaling, databases, and architecture autopsies",
  },
  {
    id: "fallback-pune-tech",
    slug: "pune-tech",
    name: "#pune-tech",
    description: "Pune engineering community, meetups, and tech careers",
  },
  {
    id: "fallback-bengaluru-tech",
    slug: "bengaluru-tech",
    name: "#bengaluru-tech",
    description: "Bengaluru engineering community, startups, and tech events",
  },
];

export default async function ChannelsPage({ searchParams }: ChannelsPageProps) {
  const { c } = await searchParams;
  const { profile } = await getWorkspaceContext();

  let channels: ChannelItem[] = FALLBACK_CHANNELS;
  let initialMessages: ChannelMessageItem[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data: dbChannels } = await supabase
      .from("channels")
      .select("id, slug, name, description")
      .is("org_id", null)
      .order("slug", { ascending: true })
      .returns<ChannelItem[]>();

    if (dbChannels && dbChannels.length > 0) {
      channels = dbChannels;
    }

    const activeChannel =
      channels.find((ch) => ch.slug === c) ?? channels[0];

    if (activeChannel && !activeChannel.id.startsWith("fallback-")) {
      const { data: rows } = await supabase
        .from("channel_messages")
        .select(
          `
          id, channel_id, author_id, content, proof_url, created_at,
          author:profiles!channel_messages_author_id_fkey(username)
        `
        )
        .eq("channel_id", activeChannel.id)
        .eq("moderation_status", "approved")
        .order("created_at", { ascending: true })
        .limit(50);

      initialMessages = (rows ?? []).map((r) => {
        const authorObj = Array.isArray(r.author) ? r.author[0] : r.author;
        return {
          id: r.id as string,
          channel_id: r.channel_id as string,
          author_id: r.author_id as string,
          content: r.content as string,
          proof_url: (r.proof_url as string | null) ?? null,
          created_at: r.created_at as string,
          author_username: (authorObj as { username?: string } | null)?.username,
        };
      });
    }
  }

  const activeChannel = channels.find((ch) => ch.slug === c) ?? channels[0];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Hash className="h-6 w-6 text-primary" />
          Realtime Stack Channels
        </h1>
        <p className="text-sm text-muted-foreground">
          Live, AI-moderated pure-tech rooms synced via Supabase Realtime.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <Card className="h-fit">
          <CardContent className="p-2">
            <ul className="space-y-1">
              {channels.map((ch) => (
                <li key={ch.slug}>
                  <Link
                    href={`/channels?c=${encodeURIComponent(ch.slug)}`}
                    className={cn(
                      "block rounded-md px-2.5 py-2 text-sm transition-colors",
                      ch.slug === activeChannel.slug
                        ? "bg-accent font-medium text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                    )}
                  >
                    {ch.name}
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <RealtimeChannelChat
          channel={activeChannel}
          initialMessages={initialMessages}
          currentUser={
            profile ? { id: profile.id, username: profile.username } : null
          }
        />
      </div>
    </div>
  );
}
