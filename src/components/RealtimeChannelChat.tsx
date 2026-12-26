"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Hash, Loader2, Send, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatShortTime } from "@/lib/format-date";
import { scrubSecrets } from "@/lib/security/scrub";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/client";

export interface ChannelItem {
  id: string;
  slug: string;
  name: string;
  description: string;
}

export interface ChannelMessageItem {
  id: string;
  channel_id: string;
  author_id: string;
  content: string;
  proof_url: string | null;
  created_at: string;
  author_username?: string;
}

interface RealtimeChannelChatProps {
  channel: ChannelItem;
  initialMessages: ChannelMessageItem[];
  currentUser: { id: string; username: string } | null;
}

export function RealtimeChannelChat({
  channel,
  initialMessages,
  currentUser,
}: RealtimeChannelChatProps) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChannelMessageItem[]>(initialMessages);
  const [content, setContent] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMessages(initialMessages);
  }, [channel.id, initialMessages]);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      return;
    }

    const supabase = createClient();
    const subscription = supabase
      .channel(`channel:${channel.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "channel_messages",
          filter: `channel_id=eq.${channel.id}`,
        },
        (payload) => {
          const incoming = payload.new as ChannelMessageItem;
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
          );
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(subscription);
    };
  }, [channel.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      router.push("/login");
      return;
    }
    const trimmed = content.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);

    try {
      const cleanContent = scrubSecrets(trimmed).sanitized;

      const modRes = await fetch("/api/moderate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: cleanContent,
          context: "channel_message",
          targetTable: "channel_messages",
        }),
      });
      const modData = (await modRes.json()) as {
        verdict?: string;
        moderation_status?: string;
        reason?: string;
        error?: string;
      };

      if (!modRes.ok) {
        throw new Error(modData.error ?? "Moderation failed.");
      }
      if (
        modData.verdict === "BLOCK_OFFTOPIC" ||
        modData.verdict === "BLOCK_UNSAFE"
      ) {
        throw new Error(
          modData.reason ?? `Message blocked (${modData.verdict}).`
        );
      }

      const supabase = createClient();
      const { data: inserted, error: insertError } = await supabase
        .from("channel_messages")
        .insert({
          channel_id: channel.id,
          org_id: null,
          author_id: currentUser.id,
          content: cleanContent,
          proof_url: proofUrl.trim() || null,
          moderation_status:
            modData.moderation_status === "pending_async"
              ? "pending_async"
              : "approved",
        })
        .select("*")
        .single<ChannelMessageItem>();

      if (insertError) throw insertError;

      if (inserted) {
        setMessages((prev) =>
          prev.some((m) => m.id === inserted.id)
            ? prev
            : [...prev, { ...inserted, author_username: currentUser.username }]
        );
      }

      setContent("");
      setProofUrl("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="flex h-[540px] flex-col">
      <CardHeader className="border-b py-3">
        <CardTitle className="flex items-center gap-1.5 text-base">
          <Hash className="h-4 w-4 text-primary" />
          {channel.name.replace(/^#/, "")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{channel.description}</p>
      </CardHeader>

      <CardContent className="flex-1 space-y-3 overflow-y-auto py-4">
        {messages.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            No messages yet in {channel.name}. Start a pure-tech thread below.
          </p>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className="rounded-lg border bg-muted/30 px-3 py-2 text-sm"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {msg.author_username ? (
                  <Link
                    href={`/u/${msg.author_username}`}
                    className="font-medium text-foreground hover:underline"
                  >
                    @{msg.author_username}
                  </Link>
                ) : (
                  <span className="font-medium text-foreground">@dev</span>
                )}
                <span>{formatShortTime(msg.created_at)}</span>
              </div>
              <p className="mt-1 whitespace-pre-wrap">{msg.content}</p>
              {msg.proof_url && (
                <a
                  href={msg.proof_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  Proof link
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </CardContent>

      <form onSubmit={handleSend} className="space-y-2 border-t p-3">
        {error && (
          <div className="flex items-center gap-1.5 text-xs text-destructive">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <div className="flex gap-2">
          <Input
            placeholder={
              currentUser
                ? `Message ${channel.name} (secrets scrubbed automatically)...`
                : "Sign in to join the channel"
            }
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={2000}
            disabled={sending}
          />
          <Button type="submit" size="icon" disabled={sending} aria-label="Send">
            {sending ? <Loader2 className="animate-spin" /> : <Send />}
          </Button>
        </div>
        <Input
          type="url"
          placeholder="Optional GitHub / CodeSandbox proof URL"
          value={proofUrl}
          onChange={(e) => setProofUrl(e.target.value)}
          className="h-8 text-xs"
          disabled={sending}
        />
      </form>
    </Card>
  );
}
