import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { DesktopSidebar } from "@/components/DesktopSidebar";
import { MobileBottomNav } from "@/components/MobileBottomNav";
import { SignOutButton } from "@/components/SignOutButton";
import { WorkspaceSwitcher } from "@/components/WorkspaceSwitcher";
import { Button } from "@/components/ui/button";
import { getWorkspaceContext } from "@/lib/workspace";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "DevProof",
    template: "%s · DevProof",
  },
  description:
    "Proof-of-Solution developer network and private Engineering OS for organizations.",
  manifest: "/manifest.json",
  applicationName: "DevProof",
  appleWebApp: {
    capable: true,
    title: "DevProof",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icons/icon-192x192.png",
    apple: "/icons/icon-192x192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { profile, organizations } = await getWorkspaceContext();
  const careerTrack = profile?.career_track ?? null;

  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen font-sans" suppressHydrationWarning>
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <span className="hidden sm:inline">DevProof</span>
          </Link>
          <WorkspaceSwitcher
            organizations={organizations}
            careerTrack={careerTrack}
            isSignedIn={Boolean(profile)}
          />
          <div className="ml-auto flex items-center gap-2">
            {profile ? (
              <>
                <Link
                  href={`/u/${profile.username}`}
                  className="hidden text-sm text-muted-foreground hover:text-foreground sm:block"
                >
                  @{profile.username} ·{" "}
                  <span className="text-primary">{profile.code_karma} karma</span>
                </Link>
                <SignOutButton />
              </>
            ) : (
              <Button asChild size="sm">
                <Link href="/login">Sign in</Link>
              </Button>
            )}
          </div>
        </header>
        <div className="flex">
          <DesktopSidebar careerTrack={careerTrack} />
          <main className="min-w-0 flex-1 px-4 pb-24 pt-6 md:pb-8">{children}</main>
        </div>
        <MobileBottomNav careerTrack={careerTrack} username={profile?.username ?? null} />
      </body>
    </html>
  );
}
