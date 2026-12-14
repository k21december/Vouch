import { createServerSupabase } from "@/lib/supabase/server";
import { SupabaseConfigError } from "@/lib/supabase/env";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

type HealthReason = "not_configured" | "unreachable" | "query_failed";

/**
 * Public liveness check. It reports whether the API can reach Postgres and a
 * short reason code. It does not return URLs, key material, key presence, or
 * database error text. Details are written to server logs for the operator.
 */
export async function GET() {
    try {
        const supabase = await createServerSupabase();
        // anon has no grant on profiles (email/phone column grants), so a
        // signed-out probe reads a table it may read; RLS returns zero rows.
        const { error } = await supabase
            .from("candidate_profiles")
            .select("user_id", { count: "exact", head: true });

        if (error) {
            console.error("[health] query_failed", error.message);
            return NextResponse.json({
                ok: false,
                dbConnected: false,
                reason: "query_failed" satisfies HealthReason,
            });
        }

        return NextResponse.json({ ok: true, dbConnected: true });
    } catch (error) {
        if (error instanceof SupabaseConfigError) {
            console.error("[health] not_configured");
            return NextResponse.json({
                ok: false,
                dbConnected: false,
                reason: "not_configured" satisfies HealthReason,
            });
        }

        const message = error instanceof Error ? error.message : "unknown";
        console.error("[health] unreachable", message);
        return NextResponse.json({
            ok: false,
            dbConnected: false,
            reason: "unreachable" satisfies HealthReason,
        });
    }
}
