"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  GraduationCap,
  KeyRound,
  Loader2,
  MailCheck,
  ShieldAlert,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { OrgType } from "@/types/database";

const ORG_TYPE_OPTIONS: Array<{
  value: OrgType;
  label: string;
  desc: string;
}> = [
  {
    value: "company",
    label: "Company Pod",
    desc: "Private Engineering OS (@company.com)",
  },
  {
    value: "college_club",
    label: "College Tech Club",
    desc: "GDSC, ACM, IEEE, Coding / Robotics Club",
  },
  {
    value: "intercollege_council",
    label: "Intercollege Council",
    desc: "Multi-college Hackathons & Tech Fests",
  },
];

export default function OrgJoinPage() {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "otp">("email");
  const [orgType, setOrgType] = useState<OrgType>("college_club");
  const [workEmail, setWorkEmail] = useState("");
  const [orgName, setOrgName] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [city, setCity] = useState("");
  const [otp, setOtp] = useState("");
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function requestOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDevOtpHint(null);
    try {
      const res = await fetch("/api/org-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request",
          orgType,
          workEmail: workEmail.trim(),
          orgName: orgName.trim() || undefined,
          collegeName: collegeName.trim() || undefined,
          city: city.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        devOtp?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Failed to send OTP.");
      if (data.devOtp) setDevOtpHint(data.devOtp);
      setStep("otp");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send code.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/org-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify",
          workEmail: workEmail.trim(),
          otp: otp.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        orgSlug?: string;
        orgType?: OrgType;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Verification failed.");
      const dest =
        data.orgSlug
          ? data.orgType === "company"
            ? `/org/${data.orgSlug}/docs`
            : `/org/${data.orgSlug}/events`
          : "/";
      router.push(dest);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid code.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col justify-center py-8">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            {orgType === "company" ? (
              <Building2 className="h-7 w-7 text-amber-500" />
            ) : orgType === "college_club" ? (
              <GraduationCap className="h-7 w-7 text-primary" />
            ) : (
              <Trophy className="h-7 w-7 text-primary" />
            )}
            <CardTitle className="text-xl">
              Create or Join an Organization
            </CardTitle>
          </div>
          <CardDescription>
            Launch a Private Company Pod, College Technical Club, or
            Intercollege Hackathon Council.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {step === "email" ? (
            <form onSubmit={requestOtp} className="space-y-4">
              <div className="grid gap-2 sm:grid-cols-3">
                {ORG_TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setOrgType(opt.value)}
                    className={`rounded-lg border p-2.5 text-left transition-colors ${
                      orgType === opt.value
                        ? "border-primary bg-primary/10"
                        : "hover:bg-accent/50"
                    }`}
                  >
                    <p className="text-xs font-semibold">{opt.label}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {opt.desc}
                    </p>
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="work-email">
                  {orgType === "company"
                    ? "Work Email (@company.com)"
                    : "College or Organizer Email"}
                </Label>
                <Input
                  id="work-email"
                  type="email"
                  required
                  placeholder={
                    orgType === "company"
                      ? "you@acme.com"
                      : "lead@college.edu.in"
                  }
                  value={workEmail}
                  onChange={(e) => setWorkEmail(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="org-name">
                  {orgType === "company"
                    ? "Company Name (optional if joining existing)"
                    : orgType === "college_club"
                      ? "Technical Club Name"
                      : "Intercollege Council / Fest Name"}
                </Label>
                <Input
                  id="org-name"
                  required={orgType !== "company"}
                  placeholder={
                    orgType === "company"
                      ? "Acme Engineering"
                      : orgType === "college_club"
                        ? "COEP Coding & AI Club"
                        : "Pune Intercollege Hackathon Council"
                  }
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                />
              </div>

              {orgType !== "company" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="college-name">Host College / University</Label>
                    <Input
                      id="college-name"
                      placeholder="COEP Tech / IIT / NIT"
                      value={collegeName}
                      onChange={(e) => setCollegeName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="org-city">City / Region</Label>
                    <Input
                      id="org-city"
                      placeholder="Pune / Bengaluru / Pan-India"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <MailCheck />}
                Send 6-Digit Verification Code
              </Button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="space-y-4">
              <p className="text-xs text-muted-foreground">
                We sent a 6-digit code to{" "}
                <span className="font-medium text-foreground">{workEmail}</span>.
              </p>

              {devOtpHint && (
                <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
                  Dev mode (Resend/Brevo not configured): your OTP is{" "}
                  <span className="font-mono font-bold">{devOtpHint}</span>
                </p>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="otp-code">6-Digit OTP</Label>
                <Input
                  id="otp-code"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  placeholder="123456"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setStep("email")}
                >
                  Back
                </Button>
                <Button type="submit" className="flex-1" disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <KeyRound />}
                  Verify &amp; Enter Workspace
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
