import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";

export async function redirectForRole(targets: {
    candidate: string;
    referrer: string;
}) {
    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();

    if (!user) redirect("/login");

    const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

    if (profile?.role === "referrer") redirect(targets.referrer);
    if (profile?.role === "candidate") redirect(targets.candidate);
    redirect("/onboarding");
}
