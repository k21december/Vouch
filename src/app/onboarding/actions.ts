"use server";

import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { fail, formFields, parse } from "@/lib/validation/common";
import { OnboardingSchema } from "@/lib/validation/profile";

export async function completeOnboarding(formData: FormData) {
    const parsed = parse(OnboardingSchema, formFields(formData));
    if (!parsed.ok) return parsed;

    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("Not authenticated");

    const { role, fullName, portfolio, phone } = parsed.data;

    const { error } = await supabase.from("profiles").upsert(
        { id: user.id, full_name: fullName, portfolio: portfolio || null, role, previous_state: "onboarding_completed" },
        { onConflict: "id" }
    );
    if (error) {
        console.error("[onboarding] profile upsert failed", error.message);
        // The role trigger refuses a change of role after onboarding.
        return fail("Could not save your profile");
    }

    // Separate UPDATE: an upsert reads EXCLUDED.email/phone, which needs the
    // SELECT grant on those columns that users don't have.
    const { error: contactError } = await supabase
        .from("profiles")
        .update({ email: user.email, phone: phone || null })
        .eq("id", user.id);
    if (contactError) {
        console.error("[onboarding] contact update failed", contactError.message);
        return fail("Could not save your contact details");
    }

    const table = role === "candidate" ? "candidate_profiles" : "referrer_profiles";
    const { error: roleError } = await supabase.from(table).upsert({ user_id: user.id });
    if (roleError) {
        console.error("[onboarding] role row failed", roleError.message);
        return fail("Could not finish onboarding");
    }
    redirect(role === "candidate" ? "/candidate/profile" : "/referrer/profile");
}
