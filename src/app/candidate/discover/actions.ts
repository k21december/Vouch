"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminClient } from "@/lib/supabase/admin";
import { SupabaseConfigError } from "@/lib/supabase/env";
import { logEvent } from "@/lib/events/logEvent";
import { computeScore } from "@/lib/matching/score";
import { createServerSupabase } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

const InterestSchema = z.object({
    referrerId: z.string().uuid(),
    jobId: z.string().uuid().nullable(),
});

export async function expressInterest(referrerId: string, jobId: string | null) {
    const parsed = InterestSchema.safeParse({ referrerId, jobId });
    if (!parsed.success) return { error: "Invalid input" };

    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { error: "Not authenticated" };

    const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

    if (profile?.role !== "candidate") {
        return { error: "Only candidates can request an intro" };
    }

    const { data: candidateProfile } = await supabase
        .from("candidate_profiles")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();

    if (!candidateProfile) {
        return { error: "Complete your profile before requesting an intro" };
    }

    let admin;
    try {
        admin = getAdminClient();
    } catch (error) {
        if (error instanceof SupabaseConfigError) {
            return { error: "Matching is unavailable until the server is configured." };
        }
        throw error;
    }

    const { data: referrerProfile, error: referrerError } = await admin
        .from("referrer_profiles")
        .select("*")
        .eq("user_id", parsed.data.referrerId)
        .maybeSingle();

    if (referrerError) return { error: referrerError.message };
    if (!referrerProfile) return { error: "That referrer is not available" };

    if (parsed.data.jobId) {
        const { data: job, error: jobError } = await admin
            .from("jobs")
            .select("id, referrer_id")
            .eq("id", parsed.data.jobId)
            .maybeSingle();
        if (jobError) return { error: jobError.message };
        if (!job || job.referrer_id !== parsed.data.referrerId) {
            return { error: "That job is not available" };
        }
    }

    const { data: existing } = await admin
        .from("matches")
        .select("id")
        .eq("candidate_id", user.id)
        .eq("referrer_id", parsed.data.referrerId)
        .maybeSingle();

    if (existing) {
        return { success: true, matchId: existing.id, already: true };
    }

    const score = computeScore(candidateProfile, referrerProfile);
    const { data: created, error: insertError } = await admin
        .from("matches")
        .insert({
            candidate_id: user.id,
            referrer_id: parsed.data.referrerId,
            job_id: parsed.data.jobId,
            score: score.totalScore,
            breakdown: score.breakdown as unknown as Json,
            candidate_response: "accepted",
            referrer_response: "pending",
        })
        .select("id")
        .single();

    if (insertError) {
        if (insertError.code === "23505") {
            const { data: raced } = await admin
                .from("matches")
                .select("id")
                .eq("candidate_id", user.id)
                .eq("referrer_id", parsed.data.referrerId)
                .maybeSingle();
            if (raced) return { success: true, matchId: raced.id, already: true };
        }
        return { error: insertError.message };
    }

    await logEvent(user.id, "interest_expressed", {
        matchId: created.id,
        referrerId: parsed.data.referrerId,
        jobId: parsed.data.jobId,
        score: score.totalScore,
    });

    revalidatePath("/candidate/discover");
    revalidatePath("/candidate/matches");
    revalidatePath("/referrer/dashboard");
    return { success: true, matchId: created.id, already: false };
}
