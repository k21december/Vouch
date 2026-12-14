"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { fail, formFields, parse } from "@/lib/validation/common";
import { JobSchema } from "@/lib/validation/job";

export async function createJob(formData: FormData) {
    const parsed = parse(JobSchema, formFields(formData));
    if (!parsed.ok) return parsed;

    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("Not authenticated");

    // The jobs insert policy checks the role too; this just gives a clearer message.
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profile?.role !== "referrer") return fail("Only referrers can post jobs");

    const { company, title, description, location, salaryRange, requirements, notes, jobUrl } = parsed.data;
    const { error } = await supabase.from("jobs").insert({
        referrer_id: user.id,
        company,
        title,
        description: description + (notes ? `\n\nNotes: ${notes}` : ""),
        location: location || null,
        salary_range: salaryRange || null,
        requirements: requirements.length > 0 ? requirements : null,
        job_url: jobUrl || null,
    });
    if (error) {
        console.error("[post-job] insert failed", error.message);
        return fail("Could not post the job");
    }
    return { ok: true as const, success: true };
}
