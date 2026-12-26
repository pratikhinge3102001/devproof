"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Github,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";

type AuthTab = "signin" | "signup" | "forgot";
type CredentialMethod = "email" | "phone";
type OAuthProvider = "github" | "google";

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1-3.22 0-5.85-2.67-5.85-5.96S8.78 6.26 12 6.26c1.83 0 3.06.78 3.76 1.45l2.57-2.47C16.68 3.7 14.55 2.75 12 2.75 6.9 2.75 2.75 6.9 2.75 12S6.9 21.25 12 21.25c5.34 0 8.88-3.75 8.88-9.04 0-.6-.07-1.06-.15-1.51z"
      />
    </svg>
  );
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") ?? "/";

  const [tab, setTab] = useState<AuthTab>("signin");
  const [method, setMethod] = useState<CredentialMethod>("email");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");

  const [busy, setBusy] = useState(false);
  const [oauthPending, setOauthPending] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(
    searchParams.get("error") ? "Sign-in failed. Please try again." : null
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [devResetLink, setDevResetLink] = useState<string | null>(null);

  async function signInWithOAuth(provider: OAuthProvider) {
    setOauthPending(provider);
    setError(null);
    try {
      const supabase = createClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(
        nextPath
      )}`;
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
          scopes: provider === "github" ? "read:user user:email" : undefined,
        },
      });
      if (oauthError) throw oauthError;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start sign-in.");
      setOauthPending(null);
    }
  }

  async function handlePasswordAuth(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    setDevResetLink(null);

    try {
      const supabase = createClient();

      if (tab === "signup") {
        const payload =
          method === "email"
            ? {
                method: "email",
                email: email.trim(),
                password,
                fullName: fullName.trim() || undefined,
              }
            : {
                method: "phone",
                phone: phone.trim(),
                password,
                fullName: fullName.trim() || undefined,
              };

        const res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok) throw new Error(data.error ?? "Sign-up failed.");
      }

      // Sign in with Supabase Password Auth to issue a standard JWT session
      const signInRes =
        method === "email"
          ? await supabase.auth.signInWithPassword({
              email: email.trim(),
              password,
            })
          : await supabase.auth.signInWithPassword({
              phone: phone.trim(),
              password,
            });

      if (signInRes.error) throw signInRes.error;

      router.push(nextPath.startsWith("/") ? nextPath : "/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    setDevResetLink(null);

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        devResetLink?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Failed to send reset email.");
      setNotice(data.message ?? "Check your inbox for the reset link.");
      if (data.devResetLink) setDevResetLink(data.devResetLink);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="items-center text-center">
        <ShieldCheck className="h-8 w-8 text-primary" />
        <CardTitle className="text-xl">
          {tab === "signin"
            ? "Sign in to DevProof"
            : tab === "signup"
              ? "Create your DevProof account"
              : "Reset your password"}
        </CardTitle>
        <CardDescription>
          One JWT login for the Public Hub and your private Org Pods.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1 text-xs">
          {(
            [
              ["signin", "Sign In"],
              ["signup", "Sign Up"],
              ["forgot", "Forgot"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                setError(null);
                setNotice(null);
                setDevResetLink(null);
              }}
              className={`rounded py-1.5 font-medium transition-colors ${
                tab === key
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "forgot" ? (
          <form onSubmit={handleForgotPassword} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="forgot-email">Account Email</Label>
              <Input
                id="forgot-email"
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <KeyRound />}
              Send Reset Link via Brevo
            </Button>
          </form>
        ) : (
          <form onSubmit={handlePasswordAuth} className="space-y-3">
            {/* Email vs Phone Toggle */}
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant={method === "email" ? "secondary" : "outline"}
                onClick={() => setMethod("email")}
              >
                <Mail className="h-3.5 w-3.5" />
                Email + Password
              </Button>
              <Button
                type="button"
                size="sm"
                variant={method === "phone" ? "secondary" : "outline"}
                onClick={() => setMethod("phone")}
              >
                <Phone className="h-3.5 w-3.5" />
                Phone + Password
              </Button>
            </div>

            {tab === "signup" && (
              <div className="space-y-1.5">
                <Label htmlFor="auth-name">Full Name (optional)</Label>
                <Input
                  id="auth-name"
                  placeholder="Pratik Sharma"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
            )}

            {method === "email" ? (
              <div className="space-y-1.5">
                <Label htmlFor="auth-email">Email</Label>
                <Input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="auth-phone">Phone Number (with country code)</Label>
                <Input
                  id="auth-phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  placeholder="+919876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="auth-password">Password</Label>
                {tab === "signin" && (
                  <button
                    type="button"
                    onClick={() => setTab("forgot")}
                    className="text-xs text-primary hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <Input
                id="auth-password"
                type="password"
                required
                minLength={8}
                autoComplete={
                  tab === "signup" ? "new-password" : "current-password"
                }
                placeholder="Min. 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {tab === "signup" ? "Create Account (JWT)" : "Sign In (JWT)"}
            </Button>
          </form>
        )}

        {error && (
          <p role="alert" className="text-center text-xs text-destructive">
            {error}
          </p>
        )}

        {notice && (
          <div className="space-y-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-400">
            <p>{notice}</p>
            {devResetLink && (
              <a
                href={devResetLink}
                className="block break-all underline"
              >
                Open Dev Reset Link
              </a>
            )}
          </div>
        )}

        <div className="relative py-1">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-card px-2 text-muted-foreground">
              or continue with OAuth
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={oauthPending !== null}
            onClick={() => signInWithOAuth("github")}
          >
            {oauthPending === "github" ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Github />
            )}
            GitHub
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={oauthPending !== null}
            onClick={() => signInWithOAuth("google")}
          >
            {oauthPending === "google" ? (
              <Loader2 className="animate-spin" />
            ) : (
              <GoogleIcon />
            )}
            Google
          </Button>
        </div>
      </CardContent>

      <CardFooter>
        <p className="w-full text-center text-xs text-muted-foreground">
          GitHub access is read-only. Password resets are sent via Brevo.
        </p>
      </CardFooter>
    </Card>
  );
}
