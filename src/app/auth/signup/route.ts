import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { crossSiteRefused, field, isSameOrigin, seeOther } from "@/lib/auth/form";
import { SignUpSchema } from "@/lib/validation/auth";

export async function POST(request: NextRequest) {
    if (!isSameOrigin(request)) return crossSiteRefused();
    const form = await request.formData();
    const parsed = SignUpSchema.safeParse({ email: field(form, "email"), password: field(form, "password") });
    if (!parsed.success) {
        return seeOther(request, `/signup?error=${parsed.error.issues[0]?.path[0] === "email" ? "email" : "password"}`);
    }

    const supabase = await createServerSupabase();
    // The confirmation email links to {SITE_URL}/auth/confirm (supabase/templates/confirmation.html).
    const { error } = await supabase.auth.signUp(parsed.data);
    if (error) {
        console.error("[auth/signup] failed", error.code ?? error.message);
        return seeOther(request, `/signup?error=${error.code === "weak_password" ? "password" : "failed"}`);
    }
    // Same page whether or not the email was already registered: GoTrue doesn't say, and neither do we.
    return seeOther(request, "/signup?sent=1");
}
