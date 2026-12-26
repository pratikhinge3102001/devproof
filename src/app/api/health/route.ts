import { NextResponse, type NextRequest } from "next/server";
import {
  getSupabaseSecretKey,
  isSupabaseConfigured,
} from "@/lib/supabase/env";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const configuredSecret = process.env.HEALTH_CHECK_SECRET;
  if (configuredSecret) {
    const providedSecret = request.headers.get("x-health-secret");
    if (providedSecret && providedSecret !== configuredSecret) {
      return NextResponse.json(
        { status: "unauthorized", error: "Invalid health check secret" },
        { status: 401 }
      );
    }
  }

  const startedAt = Date.now();

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        status: "degraded",
        db: "not_configured",
        timestamp: new Date().toISOString(),
      },
      { status: 200 }
    );
  }

  try {
    const supabase = getSupabaseSecretKey()
      ? createServiceRoleClient()
      : await createClient();
    const { data, error } = await supabase.rpc("health_check");

    if (error) {
      // Fallback lightweight query if RPC is not yet installed
      const fallback = await supabase
        .from("channels")
        .select("id", { count: "exact", head: true });

      if (fallback.error) {
        return NextResponse.json(
          {
            status: "error",
            db: "unreachable",
            message: fallback.error.message,
            latency_ms: Date.now() - startedAt,
          },
          { status: 503 }
        );
      }
    }

    return NextResponse.json(
      {
        status: "ok",
        db: "alive",
        check_value: data ?? 1,
        latency_ms: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      {
        status: "error",
        db: "exception",
        message,
        latency_ms: Date.now() - startedAt,
      },
      { status: 500 }
    );
  }
}
