import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { sendBrevoEmail } from "@/lib/email/brevo";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.in",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "rediffmail.com",
]);

const requestOtpSchema = z.object({
  action: z.literal("request"),
  workEmail: z.string().email().max(200),
  orgType: z
    .enum(["company", "college_club", "intercollege_council"])
    .optional()
    .default("company"),
  orgName: z.string().min(2).max(80).optional(),
  collegeName: z.string().max(120).optional(),
  city: z.string().max(80).optional(),
});

const verifyOtpSchema = z.object({
  action: z.literal("verify"),
  workEmail: z.string().email().max(200),
  otp: z.string().regex(/^\d{6}$/, "OTP must be 6 digits"),
});

const bodySchema = z.discriminatedUnion("action", [
  requestOtpSchema,
  verifyOtpSchema,
]);

function hashOtp(otp: string, email: string): string {
  return crypto
    .createHash("sha256")
    .update(`${email.toLowerCase()}::${otp}`)
    .digest("hex");
}

function toSlug(raw: string): string {
  const base = raw
    .toLowerCase()
    .replace(/\.[a-z]{2,}$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base.length >= 3 ? base.slice(0, 48) : `org-${base || "team"}`;
}

async function sendOtpEmail(to: string, otp: string, orgName: string) {
  const html = `<div style="font-family:sans-serif;max-width:480px;margin:0 auto">
    <h2>Verify your ${orgName} workspace</h2>
    <p>Enter this 6-digit code in DevProof to unlock your organization workspace:</p>
    <p style="font-size:28px;font-weight:700;letter-spacing:6px">${otp}</p>
    <p style="color:#666;font-size:12px">This code expires in 15 minutes.</p>
  </div>`;

  // Prefer Resend if configured, otherwise fall back to Brevo
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    const from = process.env.RESEND_FROM_EMAIL ?? "verify@devproof.app";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: `Your DevProof verification code for ${orgName}: ${otp}`,
        html,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Resend API error (${res.status}): ${errText.slice(0, 200)}`);
    }
    return { delivered: true };
  }

  const brevo = await sendBrevoEmail({
    toEmail: to,
    subject: `Your DevProof verification code for ${orgName}: ${otp}`,
    htmlContent: html,
  });

  if (brevo.delivered) {
    return { delivered: true };
  }

  return {
    delivered: false,
    devOtp: process.env.NODE_ENV === "development" ? otp : undefined,
  };
}

export async function POST(request: NextRequest) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const admin = createServiceRoleClient();
  const workEmail = parsed.data.workEmail.trim().toLowerCase();
  const domain = workEmail.split("@")[1] ?? "";

  if (parsed.data.action === "request") {
    const { orgType, orgName, collegeName, city } = parsed.data;

    // Company Pods strictly require a corporate domain; College Clubs & Intercollege Councils
    // accept college emails (.edu/.ac.in) or organizer emails with a club name.
    if (orgType === "company" && (!domain || FREE_EMAIL_DOMAINS.has(domain))) {
      return NextResponse.json(
        {
          error:
            "Company Pods require a corporate @company.com email. Switch to College Club or Intercollege Council for campus orgs.",
        },
        { status: 400 }
      );
    }

    if (orgType !== "company" && !orgName?.trim()) {
      return NextResponse.json(
        { error: "Please enter your Club or Intercollege Council name." },
        { status: 400 }
      );
    }

    const displayName =
      orgName?.trim() ||
      domain
        .split(".")[0]
        .replace(/[-_]/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());

    const targetSlug =
      orgType === "company" ? toSlug(domain) : toSlug(displayName);

    let { data: org } =
      orgType === "company"
        ? await admin
            .from("organizations")
            .select("id, slug, name, domain, org_type")
            .eq("domain", domain)
            .eq("org_type", "company")
            .maybeSingle()
        : await admin
            .from("organizations")
            .select("id, slug, name, domain, org_type")
            .eq("slug", targetSlug)
            .maybeSingle();

    let isCreator = false;
    if (!org) {
      const { data: created, error: createErr } = await admin
        .from("organizations")
        .insert({
          slug: targetSlug,
          name: displayName,
          domain,
          org_type: orgType,
          college_name: collegeName?.trim() || null,
          city: city?.trim() || null,
          created_by: user.id,
        })
        .select("id, slug, name, domain, org_type")
        .single();

      if (createErr) {
        return NextResponse.json({ error: createErr.message }, { status: 500 });
      }
      org = created;
      isCreator = true;
    }

    await admin.from("org_members").upsert(
      {
        org_id: org.id,
        user_id: user.id,
        work_email: workEmail,
        role: isCreator ? "org_superadmin" : "org_member",
        verified: false,
      },
      { onConflict: "org_id,user_id" }
    );

    const otp = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    const { error: otpErr } = await admin.from("org_email_otps").insert({
      org_id: org.id,
      user_id: user.id,
      work_email: workEmail,
      otp_hash: hashOtp(otp, workEmail),
      expires_at: expiresAt,
    });

    if (otpErr) {
      return NextResponse.json({ error: otpErr.message }, { status: 500 });
    }

    try {
      const delivery = await sendOtpEmail(workEmail, otp, org.name);
      return NextResponse.json({
        ok: true,
        orgName: org.name,
        orgSlug: org.slug,
        orgType: org.org_type,
        delivered: delivery.delivered,
        ...(delivery.devOtp ? { devOtp: delivery.devOtp } : {}),
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to send OTP email" },
        { status: 502 }
      );
    }
  }

  // Action: verify
  const otpHash = hashOtp(parsed.data.otp, workEmail);
  const { data: otpRow } = await admin
    .from("org_email_otps")
    .select("id, org_id, expires_at")
    .eq("user_id", user.id)
    .eq("work_email", workEmail)
    .eq("otp_hash", otpHash)
    .eq("consumed", false)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!otpRow) {
    return NextResponse.json({ error: "Invalid verification code." }, { status: 400 });
  }

  if (new Date(otpRow.expires_at).getTime() < Date.now()) {
    return NextResponse.json(
      { error: "Verification code expired. Please request a new one." },
      { status: 400 }
    );
  }

  await Promise.all([
    admin.from("org_email_otps").update({ consumed: true }).eq("id", otpRow.id),
    admin
      .from("org_members")
      .update({ verified: true, verified_at: new Date().toISOString() })
      .eq("org_id", otpRow.org_id)
      .eq("user_id", user.id),
  ]);

  const { data: org } = await admin
    .from("organizations")
    .select("slug, name, org_type")
    .eq("id", otpRow.org_id)
    .single();

  return NextResponse.json({
    ok: true,
    verified: true,
    orgSlug: org?.slug ?? null,
    orgName: org?.name ?? null,
    orgType: org?.org_type ?? "company",
  });
}
