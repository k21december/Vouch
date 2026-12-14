"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { fail, formFields, parse } from "@/lib/validation/common";
import { ReferrerProfileSchema } from "@/lib/validation/profile";

export async function updateReferrerProfile(formData: FormData) {
    const parsed = parse(ReferrerProfileSchema, formFields(formData));
    if (!parsed.ok) return parsed;

    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("Not authenticated");

    const { company, jobTitle, seniority, referRoles, preferSkills, preferDomains } = parsed.data;
    const { error } = await supabase.from("referrer_profiles").upsert({
        user_id: user.id,
        company,
        job_title: jobTitle,
        seniority,
        refer_roles: referRoles,
        prefer_skills: preferSkills,
        prefer_domains: preferDomains,
    });
    if (error) {
        console.error("[referrer-profile] save failed", error.message);
        return fail("Could not save your profile");
    }
    return { ok: true as const, success: true };
}
