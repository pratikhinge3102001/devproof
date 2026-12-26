"use client";

import { useState } from "react";
import { ExternalLink, Loader2, Search, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface DocSearchResult {
  id: string;
  entry_type: string;
  title: string;
  summary: string;
  proof_url: string | null;
  external_doc_url: string | null;
  stack_tags: string[];
  similarity?: number;
}

export function OrgDocSearchBar({ orgId }: { orgId: string }) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<string | null>(null);
  const [results, setResults] = useState<DocSearchResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai-doc-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          orgId,
          entryTypes: ["doc", "external_doc", "blueprint", "til", "autopsy"],
        }),
      });
      const data = (await res.json()) as {
        mode?: string;
        results?: DocSearchResult[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Search failed.");
      setMode(data.mode ?? null);
      setResults(data.results ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <form onSubmit={runSearch} className="flex gap-2">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Semantic search across internal docs, Drive/Notion links, blueprints & TILs..."
        />
        <Button type="submit" disabled={loading}>
          {loading ? <Loader2 className="animate-spin" /> : <Search />}
          Search
        </Button>
      </form>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {results !== null && (
        <Card>
          <CardContent className="space-y-3 py-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{results.length} matching doc(s)</span>
              {mode && (
                <Badge variant="outline" className="gap-1">
                  <Sparkles className="h-3 w-3 text-primary" />
                  {mode === "semantic_halfvec_768"
                    ? "halfvec(768) Semantic"
                    : "Keyword Search"}
                </Badge>
              )}
            </div>

            {results.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No matching internal documents found.
              </p>
            ) : (
              <ul className="space-y-2">
                {results.map((r) => (
                  <li
                    key={r.id}
                    className="rounded-md border bg-muted/30 p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{r.title}</span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="secondary">{r.entry_type}</Badge>
                        {typeof r.similarity === "number" && (
                          <Badge variant="success">
                            {Math.round(r.similarity * 100)}% match
                          </Badge>
                        )}
                      </div>
                    </div>
                    {r.summary && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {r.summary}
                      </p>
                    )}
                    {(r.external_doc_url || r.proof_url) && (
                      <a
                        href={r.external_doc_url ?? r.proof_url ?? "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                      >
                        Open reference
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
