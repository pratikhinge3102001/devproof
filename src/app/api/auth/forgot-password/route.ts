import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { sendBrevoEmail } from "@/lib/email/brevo";
import { createServiceRoleClient } from "@/lib/supabase/server";

const forgotSchema = z.object({
  email: z.string().email("Please enter a valid email address").max(200),
});

/**
 * Generates an official Supabase JWT recovery link and sends it via Brevo.
 */
export async function POST(request: NextRequest) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = forgotSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please enter a valid email address." },
      { status: 400 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const origin =
    process.env.NEXT_PUBLIC_APP_URL ||
    request.headers.get("origin") ||
    "http://localhost:3000";

  const redirectTo = `${origin.replace(/\/$/, "")}/auth/callback?next=/reset-password`;

  try {
    const admin = createServiceRoleClient();
    const { data, error } = await admin.auth.admin.generateLink({
      type: "recovery",
      email,
      options: { redirectTo },
    });

    if (error || !data?.properties?.action_link) {
      // Do not leak whether an email exists in production
      return NextResponse.json({
        ok: true,
        delivered: false,
        message:
          "If an account exists for that email, a password reset link has been sent.",
      });
    }

    const resetLink = data.properties.action_link;

    const brevoRes = await sendBrevoEmail({
      toEmail: email,
      subject: "Reset your DevProof password",
      htmlContent: `<div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:16px">
        <h2 style="margin-bottom:8px">Reset your DevProof password</h2>
        <p style="color:#444;line-height:1.5">
          We received a request to reset the password for your DevProof account.
          Click the button below to choose a new password:
        </p>
        <p style="margin:24px 0">
          <a href="${resetLink}" style="background:#16a34a;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600">
            Reset Password
          </a>
        </p>
        <p style="color:#666;font-size:12px;word-break:break-all">
          Or copy this link into your browser:<br />${resetLink}
        </p>
        <p style="color:#888;font-size:12px">If you did not request a password reset, you can safely ignore this email.</p>
      </div>`,
    });

    return NextResponse.json({
      ok: true,
      delivered: brevoRes.delivered,
      message: brevoRes.delivered
        ? "Password reset link sent via Brevo. Check your inbox."
        : "Brevo keys not configured yet; using dev preview link below.",
      ...(!brevoRes.delivered && process.env.NODE_ENV === "development"
        ? { devResetLink: resetLink }
        : {}),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not send password reset email.",
      },
      { status: 502 }
    );
  }
}
