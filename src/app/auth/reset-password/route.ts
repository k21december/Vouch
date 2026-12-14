import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { crossSiteRefused, field, isSameOrigin, seeOther } from "@/lib/auth/form";
import { ResetPasswordSchema } from "@/lib/validation/auth";

// Needs the session that /auth/confirm?type=recovery created.
export async function POST(request: NextRequest) {
    if (!isSameOrigin(request)) return crossSiteRefused();
    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return seeOther(request, "/login?error=link");

    const form = await request.formData();
    const parsed = ResetPasswordSchema.safeParse({ password: field(form, "password"), confirm: field(form, "confirm") });
    if (!parsed.success) {
        return seeOther(request, `/reset-password?error=${parsed.error.issues[0]?.path[0] === "confirm" ? "mismatch" : "password"}`);
    }

    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
    if (error) {
        console.error("[auth/reset-password] failed", error.code ?? error.message);
        return seeOther(request, `/reset-password?error=${error.code === "same_password" ? "same" : "failed"}`);
    }
    return seeOther(request, "/"); // the home page routes a signed-in user by role
}
