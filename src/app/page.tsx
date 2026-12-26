import Link from "next/link";
import {
  BookOpen,
  Briefcase,
  GraduationCap,
  LifeBuoy,
  MessageSquareCode,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const PUBLIC_FEATURES = [
  {
    icon: MessageSquareCode,
    title: "Proof-of-Solution Q&A",
    description: "Answers backed by repos and sandboxes, with version-tagged sign-offs.",
  },
  {
    icon: GraduationCap,
    title: "Student Guidance Tickets",
    description: "3-field tickets: context link, what you tried, one specific question.",
  },
  {
    icon: Briefcase,
    title: "Transparent LPA Jobs",
    description: "Salary bands up front, plus a two-tier Notice Period Relay.",
  },
];

const ORG_FEATURES = [
  {
    icon: BookOpen,
    title: "Zero-Migration Docs Hub",
    description: "Index native notes and external Drive/GitHub docs with semantic search.",
  },
  {
    icon: LifeBuoy,
    title: "PR & Bug Rescue",
    description: "Cross-project review queue and unblock micro-bounties.",
  },
  {
    icon: ShieldCheck,
    title: "Zero-KT Handover",
    description: "AI handover packets with manager sign-off and an audit certificate.",
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-5xl space-y-10">
      <section className="space-y-4">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Show your proof, not your pitch.
        </h1>
        <p className="max-w-2xl text-muted-foreground">
          DevProof is a pure-tech developer network and a private Engineering OS for
          your team, with one login and two strictly isolated workspaces.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/qa">Browse Q&amp;A</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/org/join">Set up an Org Pod</Link>
          </Button>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-primary">
          Global Public Hub
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {PUBLIC_FEATURES.map((f) => (
            <Card key={f.title}>
              <CardHeader>
                <f.icon className="h-5 w-5 text-primary" />
                <CardTitle className="text-base">{f.title}</CardTitle>
                <CardDescription>{f.description}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-amber-500">
          Private Organization Pod
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {ORG_FEATURES.map((f) => (
            <Card key={f.title}>
              <CardHeader>
                <f.icon className="h-5 w-5 text-amber-500" />
                <CardTitle className="text-base">{f.title}</CardTitle>
                <CardDescription>{f.description}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
