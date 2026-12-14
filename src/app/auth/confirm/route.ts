import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { seeOther } from "@/lib/auth/form";
import { safeNext } from "@/lib/auth/safeNext";
import { OtpTypeSchema } from "@/lib/validation/auth";

// Email links land here: /auth/confirm?token_hash=...&type=email|recovery[&next=/path]
// verifyOtp swaps the one-time token hash for a session (cookies set by the SSR client).
export async function GET(request: NextRequest) {
    const params = request.nextUrl.searchParams;
    const tokenHash = params.get("token_hash");
    const type = OtpTypeSchema.safeParse(params.get("type"));

    if (tokenHash && type.success) {
        const supabase = await createServerSupabase();
        const { error } = await supabase.auth.verifyOtp({ type: type.data, token_hash: tokenHash });
        if (!error) {
            const fallback = type.data === "recovery" ? "/reset-password" : "/onboarding";
            return seeOther(request, safeNext(params.get("next")) ?? fallback);
        }
        console.error("[auth/confirm] verifyOtp failed", error.code ?? error.message);
    }
    return seeOther(request, "/login?error=link");
}
