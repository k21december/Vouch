import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { crossSiteRefused, field, isSameOrigin, seeOther } from "@/lib/auth/form";
import { ForgotPasswordSchema } from "@/lib/validation/auth";

export async function POST(request: NextRequest) {
    if (!isSameOrigin(request)) return crossSiteRefused();
    const form = await request.formData();
    const parsed = ForgotPasswordSchema.safeParse({ email: field(form, "email") });
    // Only the email's *format* is reported; it says nothing about whether an account exists.
    if (!parsed.success) return seeOther(request, "/forgot-password?error=email");

    const supabase = await createServerSupabase();
    // The recovery email links to {SITE_URL}/auth/confirm?type=recovery (supabase/templates/recovery.html).
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email);
    if (error) console.error("[auth/forgot-password] failed", error.code ?? error.message);
    // Always the same response, so this form can't be used to find out who has an account.
    return seeOther(request, "/forgot-password?sent=1");
}
