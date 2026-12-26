import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase/server";

const emailSignupSchema = z.object({
  method: z.literal("email"),
  email: z.string().email().max(200),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  fullName: z.string().min(2).max(80).optional(),
});

const phoneSignupSchema = z.object({
  method: z.literal("phone"),
  phone: z
    .string()
    .regex(
      /^\+[1-9]\d{7,14}$/,
      "Phone must be in E.164 format (e.g. +919876543210)"
    ),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  fullName: z.string().min(2).max(80).optional(),
});

const signupSchema = z.discriminatedUnion("method", [
  emailSignupSchema,
  phoneSignupSchema,
]);

/**
 * JWT-based Signup for Email+Password or Phone+Password.
 * Uses Supabase Admin API so phone+password works on the free tier without an SMS gateway,
 * then the client signs in immediately to receive a standard Supabase JWT session.
 */
export async function POST(request: NextRequest) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) {
    const firstErr =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ??
      "Invalid signup input";
    return NextResponse.json({ error: firstErr }, { status: 400 });
  }

  try {
    const admin = createServiceRoleClient();
    const fullName = parsed.data.fullName?.trim();

    if (parsed.data.method === "email") {
      const email = parsed.data.email.trim().toLowerCase();
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: parsed.data.password,
        email_confirm: true,
        user_metadata: {
          ...(fullName ? { full_name: fullName } : {}),
        },
      });

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({ ok: true, userId: data.user?.id });
    }

    // Phone + Password signup
    const phone = parsed.data.phone.trim();
    const { data, error } = await admin.auth.admin.createUser({
      phone,
      password: parsed.data.password,
      phone_confirm: true,
      user_metadata: {
        ...(fullName ? { full_name: fullName } : {}),
        preferred_username: `dev${phone.slice(-4)}`,
      },
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true, userId: data.user?.id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Signup failed" },
      { status: 500 }
    );
  }
}
