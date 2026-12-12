"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logEvent } from "@/lib/events/logEvent";
import { createServerSupabase } from "@/lib/supabase/server";
import type { MatchResponse } from "./matchStatus";

const RespondSchema = z.object({
    matchId: z.string().uuid(),
    response: z.enum(["accepted", "declined"]),
    reason: z.string().trim().max(500).optional(),
});

export async function respondToMatch(
    matchId: string,
    response: MatchResponse,
    reason?: string
) {
    if (response === "pending") return { error: "Choose accept or decline" };

    const parsed = RespondSchema.safeParse({ matchId, response, reason });
    if (!parsed.success) return { error: "Invalid input" };

    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { error: "Not authenticated" };

    const { data: match, error: loadError } = await supabase
        .from("matches")
        .select("id, candidate_id, referrer_id, candidate_response, referrer_response")
        .eq("id", parsed.data.matchId)
        .maybeSingle();

    if (loadError) return { error: loadError.message };
    if (!match) return { error: "Match not found" };

    const isCandidate = match.candidate_id === user.id;
    const isReferrer = match.referrer_id === user.id;
    if (!isCandidate && !isReferrer) return { error: "Not allowed" };

    const current = isCandidate ? match.candidate_response : match.referrer_response;
    if (current === "declined") return { error: "You already declined this match" };
    if (current === "accepted" && parsed.data.response !== "declined") {
        return { error: "You already accepted this match" };
    }
    if (current === parsed.data.response) return { success: true };

    if (isReferrer && parsed.data.response === "declined" && !parsed.data.reason) {
        return { error: "A reason is required" };
    }

    const patch = isCandidate
        ? { candidate_response: parsed.data.response }
        : { referrer_response: parsed.data.response };

    const { error } = await supabase.from("matches").update(patch).eq("id", match.id);
    if (error) return { error: error.message };

    if (isReferrer && current === "pending") {
        const { error: decisionError } = await supabase.from("decisions").insert({
            match_id: match.id,
            referrer_id: user.id,
            candidate_id: match.candidate_id,
            decision: parsed.data.response === "accepted" ? "accept" : "decline",
            reason: parsed.data.reason ?? null,
        });
        if (decisionError && decisionError.code !== "23505") {
            console.error("[respondToMatch] decision insert failed", decisionError.message);
        }
    }

    await logEvent(user.id, "decision_made", {
        matchId: match.id,
        response: parsed.data.response,
        side: isCandidate ? "candidate" : "referrer",
    });

    revalidatePath("/candidate/matches");
    revalidatePath("/referrer/dashboard");
    revalidatePath(`/matches/${match.id}`);
    return { success: true };
}
