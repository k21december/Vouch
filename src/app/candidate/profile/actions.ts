"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { fail, formFields, parse } from "@/lib/validation/common";
import { CandidateProfileSchema, PortfolioFileSchema } from "@/lib/validation/profile";

export async function updateCandidateProfile(formData: FormData) {
    const parsed = parse(CandidateProfileSchema, formFields(formData));
    if (!parsed.ok) return parsed;

    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("Not authenticated");

    const { yearsWorking, skills, domains, intentRole, intentRoleCustom } = parsed.data;
    const { error } = await supabase.from("candidate_profiles").upsert(
        {
            user_id: user.id,
            years_working: yearsWorking,
            skills,
            domains,
            intent_role: intentRole,
            intent_role_custom: intentRole === "Other" ? intentRoleCustom : null,
        },
        { onConflict: "user_id" }
    );
    if (error) {
        console.error("[candidate-profile] save failed", error.message);
        return fail("Could not save your profile");
    }
    return { ok: true as const, success: true };
}

export async function uploadPortfolio(formData: FormData) {
    const parsed = parse(PortfolioFileSchema, formData.get("file"));
    if (!parsed.ok) return parsed;
    const file = parsed.data;

    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("Not authenticated");

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    // The first folder is the owner's id: the storage policies key on it.
    const storagePath = `${user.id}/${Date.now()}_${safeName}`;

    const { error: uploadErr } = await supabase.storage
        .from("portfolios")
        .upload(storagePath, file, { contentType: "application/pdf", upsert: false });
    if (uploadErr) {
        console.error("[portfolio] upload failed", uploadErr.message);
        return fail("Could not upload your file. File storage may be unavailable right now; your profile was not changed.");
    }

    const uploadedAt = new Date().toISOString();
    const { error: dbErr } = await supabase.from("candidate_profiles").upsert(
        { user_id: user.id, portfolio_path: storagePath, portfolio_filename: file.name, portfolio_uploaded_at: uploadedAt },
        { onConflict: "user_id" }
    );
    if (dbErr) {
        console.error("[portfolio] save failed", dbErr.message);
        return fail("Could not save your file");
    }
    return { ok: true as const, success: true, filename: file.name, uploadedAt };
}
