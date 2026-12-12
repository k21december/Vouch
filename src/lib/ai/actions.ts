"use server";

import { z } from "zod";
import { CANDIDATE_COLUMNS, REFERRER_COLUMNS } from "@/lib/discovery/columns";
import type { CandidateFields, ReferrerFields } from "@/lib/discovery/deck";
import { logEvent } from "@/lib/events/logEvent";
import type { ScoreBreakdown } from "@/lib/matching/score";
import { displayName } from "@/lib/profile/displayName";
import { getAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { complete } from "./client";
import { decideAi, startOfUtcDay } from "./decide";
import { explainMatch, suggestProfileEdits, suggestReplies } from "./index";

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;
type Named = { full_name: string | null; first_name: string | null; last_name: string | null; headline: string | null } | null;

const MatchId = z.string().uuid();
// Makes the ai helpers return their template text without touching the network.
const offline = async () => null;

/** Today's ai_call events for this user. Fails closed: if we can't count, don't spend. */
async function callsToday(userId: string): Promise<number> {
    try {
        const { count, error } = await getAdminClient()
            .from("events")
            .select("id", { count: "exact", head: true })
            .eq("user_id", userId)
            .eq("type", "ai_call")
            .gte("created_at", startOfUtcDay());
        return error ? Infinity : (count ?? 0);
    } catch {
        return Infinity;
    }
}

/** Logs the call first (so parallel requests count), then runs the model and reports if it answered. */
async function liveCall<T>(userId: string, kind: string, run: (c: typeof complete) => Promise<T>) {
    await logEvent(userId, "ai_call", { kind });
    let live = false;
    const value = await run(async (args) => {
        const out = await complete(args);
        live = out !== null;
        return out;
    });
    return { value, live };
}

function candidateForAi(p: Named, c: CandidateFields | null) {
    return {
        role: "candidate",
        full_name: displayName(p),
        headline: p?.headline ?? undefined,
        seniority: c?.seniority,
        skills: c?.skills ?? [],
        interests: c?.domains ?? [],
        target_roles: [c?.intent_role_custom || c?.intent_role].filter(Boolean),
    };
}

function referrerForAi(p: Named, r: ReferrerFields | null) {
    return {
        role: "referrer",
        full_name: displayName(p),
        headline: p?.headline ?? undefined,
        title: r?.job_title ?? undefined,
        company: r?.company ?? undefined,
        seniority: r?.seniority,
        skills: r?.prefer_skills ?? [],
        interests: r?.prefer_domains ?? [],
        target_roles: r?.refer_roles ?? [],
    };
}

async function userId(supabase: Supabase) {
    const {
        data: { user },
    } = await supabase.auth.getUser();
    return user?.id ?? null;
}

/** A match the caller is part of. Read with the user's client, so RLS decides. */
async function loadMatch(supabase: Supabase, matchId: string, uid: string) {
    if (!MatchId.safeParse(matchId).success) return null;
    const { data } = await supabase
        .from("matches")
        .select("id, status, candidate_id, referrer_id, breakdown, ai_explanation")
        .eq("id", matchId)
        .maybeSingle();
    if (!data || (data.candidate_id !== uid && data.referrer_id !== uid)) return null;
    return data;
}

export async function getMatchExplanation(matchId: string): Promise<{ text: string } | { error: string }> {
    const supabase = await createServerSupabase();
    const uid = await userId(supabase);
    if (!uid) return { error: "Not signed in" };
    const match = await loadMatch(supabase, matchId, uid);
    if (!match) return { error: "Match not found" };

    const decision = decideAi(match.ai_explanation, match.ai_explanation ? 0 : await callsToday(uid));
    if (decision.kind === "cached") return { text: decision.text };

    const [{ data: people }, { data: cand }, { data: ref }] = await Promise.all([
        supabase.from("profiles").select("id, full_name, first_name, last_name, headline").in("id", [match.candidate_id, match.referrer_id]),
        supabase.from("candidate_profiles").select(CANDIDATE_COLUMNS).eq("user_id", match.candidate_id).maybeSingle(),
        supabase.from("referrer_profiles").select(REFERRER_COLUMNS).eq("user_id", match.referrer_id).maybeSingle(),
    ]);
    const byId = new Map((people ?? []).map((p) => [p.id, p]));
    const candidate = candidateForAi(byId.get(match.candidate_id) ?? null, cand);
    const referrer = referrerForAi(byId.get(match.referrer_id) ?? null, ref);
    const raw = (match.breakdown ?? {}) as Partial<ScoreBreakdown>;
    const breakdown = { roleAlignment: raw.roleAlignment ?? 0, riskReduction: raw.riskReduction ?? 0, intentFit: raw.intentFit ?? 0 };

    if (decision.kind === "capped") return { text: await explainMatch(candidate, referrer, breakdown, { complete: offline }) };

    const { value, live } = await liveCall(uid, "explain", (c) => explainMatch(candidate, referrer, breakdown, { complete: c }));
    // Cache only real model output, so a template written while offline doesn't stick forever.
    if (live) {
        const { error } = await getAdminClient().from("matches").update({ ai_explanation: value }).eq("id", match.id);
        if (error) console.error("[ai] caching explanation failed", error.message);
    }
    return { text: value };
}

export async function getProfileSuggestions(): Promise<{ suggestions: string[] } | { error: string }> {
    const supabase = await createServerSupabase();
    const uid = await userId(supabase);
    if (!uid) return { error: "Not signed in" };

    const { data: me } = await supabase.from("profiles").select("role, full_name, first_name, last_name, headline").eq("id", uid).maybeSingle();
    let profile: Record<string, unknown>;
    let targetRole: string;
    if (me?.role === "candidate") {
        const { data } = await supabase.from("candidate_profiles").select(CANDIDATE_COLUMNS).eq("user_id", uid).maybeSingle();
        profile = candidateForAi(me, data);
        targetRole = data?.intent_role_custom || data?.intent_role || "software engineer";
    } else if (me?.role === "referrer") {
        const { data } = await supabase.from("referrer_profiles").select(REFERRER_COLUMNS).eq("user_id", uid).maybeSingle();
        profile = referrerForAi(me, data);
        targetRole = "referrer who candidates want to reach";
    } else {
        return { error: "Finish onboarding first" };
    }

    const decision = decideAi(null, await callsToday(uid));
    if (decision.kind !== "generate") return { suggestions: await suggestProfileEdits(profile, targetRole, { complete: offline }) };
    const { value } = await liveCall(uid, "profile", (c) => suggestProfileEdits(profile, targetRole, { complete: c }));
    return { suggestions: value };
}

export async function getReplySuggestions(matchId: string): Promise<{ suggestions: string[] } | { error: string }> {
    const supabase = await createServerSupabase();
    const uid = await userId(supabase);
    if (!uid) return { error: "Not signed in" };
    const match = await loadMatch(supabase, matchId, uid);
    if (!match || match.status !== "accepted") return { error: "Match not found" };

    const { data: rows } = await supabase
        .from("chat_messages")
        .select("sender_id, content")
        .eq("match_id", match.id)
        .order("created_at", { ascending: false })
        .limit(10);
    const messages = (rows ?? []).reverse().map((m) => ({ fromMe: m.sender_id === uid, body: m.content }));
    const myRole = match.candidate_id === uid ? "candidate" : "referrer";

    // No cache: replies depend on the latest messages.
    const decision = decideAi(null, await callsToday(uid));
    if (decision.kind !== "generate") return { suggestions: await suggestReplies(messages, myRole, { complete: offline }) };
    const { value } = await liveCall(uid, "replies", (c) => suggestReplies(messages, myRole, { complete: c }));
    return { suggestions: value };
}
