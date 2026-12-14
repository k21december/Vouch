import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { crossSiteRefused, field, isSameOrigin, seeOther } from "@/lib/auth/form";
import { homeForRole, safeNext } from "@/lib/auth/safeNext";
import { LoginSchema } from "@/lib/validation/auth";

export async function POST(request: NextRequest) {
    if (!isSameOrigin(request)) return crossSiteRefused();
    const form = await request.formData();
    const next = safeNext(field(form, "next"));
    const back = (error: string) =>
        seeOther(request, `/login?error=${error}${next ? `&next=${encodeURIComponent(next)}` : ""}`);

    const parsed = LoginSchema.safeParse({ email: field(form, "email"), password: field(form, "password") });
    if (!parsed.success) return back("input");

    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
    if (error) {
        if (error.code === "email_not_confirmed") return back("unconfirmed");
        if (error.code === "invalid_credentials") return back("invalid");
        console.error("[auth/login] failed", error.code ?? error.message);
        return back("failed");
    }

    if (next) return seeOther(request, next);
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
    return seeOther(request, homeForRole(profile?.role));
}
