"use server";

import { revalidatePath } from "next/cache";
import { logEvent } from "@/lib/events/logEvent";
import { computeScore } from "@/lib/matching/score";
import { getAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { SupabaseConfigError } from "@/lib/supabase/env";
import { createServerSupabase } from "@/lib/supabase/server";
import { fail, parse, type Fail } from "@/lib/validation/common";
import { SwipeSchema } from "@/lib/validation/discovery";
import { CANDIDATE_COLUMNS, JOB_COLUMNS, PROFILE_COLUMNS, REFERRER_COLUMNS } from "./columns";
import { buildDeck, type CandidateFields, type DeckCard, type JobFields, type PoolEntry, type ReferrerFields, type Role } from "./deck";

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;
type Viewer =
    | { id: string; role: "candidate"; profile: CandidateFields }
    | { id: string; role: "referrer"; profile: ReferrerFields };

const POOL_SIZE = 200;

/** Signed-in user, their role and their role profile. Errors are user-facing strings. */
async function loadViewer(supabase: Supabase): Promise<Viewer | { error: string }> {
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { error: "Not signed in" };

    const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (me?.role === "candidate") {
        const { data } = await supabase.from("candidate_profiles").select(CANDIDATE_COLUMNS).eq("user_id", user.id).maybeSingle();
        return data ? { id: user.id, role: "candidate", profile: data } : { error: "Complete your profile first" };
    }
    if (me?.role === "referrer") {
        const { data } = await supabase.from("referrer_profiles").select(REFERRER_COLUMNS).eq("user_id", user.id).maybeSingle();
        return data ? { id: user.id, role: "referrer", profile: data } : { error: "Complete your profile first" };
    }
    return { error: "Finish onboarding first" };
}

export async function getDeck(): Promise<{ cards: DeckCard[] } | { error: string }> {
    const supabase = await createServerSupabase();
    const viewer = await loadViewer(supabase);
    if ("error" in viewer) return viewer;
    const otherRole: Role = viewer.role === "candidate" ? "referrer" : "candidate";

    // RLS limits swipes to the viewer's own rows.
    const { data: swipes, error: swipeError } = await supabase
        .from("swipes")
        .select("target_id")
        .eq("swiper_id", viewer.id);
    if (swipeError) return { error: "Could not load your deck" };
    const swipedIds = (swipes ?? []).map((s) => s.target_id);

    // shortcut: pool cap 200 scored in Node, upgrade to precomputed scores at scale.
    // shortcut: swiped ids go in the URL to keep them out of the 200; past ~1k swipes move this into SQL.
    let poolQuery = supabase
        .from("profiles")
        .select(PROFILE_COLUMNS)
        .eq("role", otherRole)
        .order("created_at", { ascending: false })
        .limit(POOL_SIZE);
    if (swipedIds.length) poolQuery = poolQuery.not("id", "in", `(${swipedIds.join(",")})`);
    const { data: people, error: poolError } = await poolQuery;
    if (poolError) return { error: "Could not load your deck" };

    const ids = (people ?? []).map((p) => p.id);
    const candidates = new Map<string, CandidateFields>();
    const referrers = new Map<string, ReferrerFields>();
    const jobs = new Map<string, JobFields[]>();

    if (ids.length && otherRole === "candidate") {
        const { data, error } = await supabase.from("candidate_profiles").select(CANDIDATE_COLUMNS).in("user_id", ids);
        if (error) return { error: "Could not load your deck" };
        for (const row of data) candidates.set(row.user_id, row);
    }
    if (ids.length && otherRole === "referrer") {
        const [{ data, error }, { data: jobRows, error: jobError }] = await Promise.all([
            supabase.from("referrer_profiles").select(REFERRER_COLUMNS).in("user_id", ids),
            supabase.from("jobs").select(JOB_COLUMNS).in("referrer_id", ids).order("created_at", { ascending: false }),
        ]);
        if (error || jobError) return { error: "Could not load your deck" };
        for (const row of data) referrers.set(row.user_id, row);
        for (const { referrer_id, title, company } of jobRows) {
            jobs.set(referrer_id, [...(jobs.get(referrer_id) ?? []), { title, company }]);
        }
    }

    const pool: PoolEntry[] = (people ?? []).map((profile) => ({
        profile,
        candidate: candidates.get(profile.id),
        referrer: referrers.get(profile.id),
        jobs: jobs.get(profile.id),
    }));
    return { cards: buildDeck(viewer.role, viewer.profile, pool, swipedIds) };
}

export async function swipe(
    targetId: string,
    liked: boolean
): Promise<{ ok: true; matched: boolean; matchId: string | null } | Fail> {
    const parsed = parse(SwipeSchema, { targetId, liked });
    if (!parsed.ok) return parsed;

    const supabase = await createServerSupabase();
    const viewer = await loadViewer(supabase);
    if ("error" in viewer) return fail(viewer.error);
    if (parsed.data.targetId === viewer.id) return fail("You can't swipe on yourself");

    // Read the target with the user's client: RLS only returns people this
    // user may see, so a guessed id for a hidden profile reads as missing.
    const { data: target } = await supabase
        .from("profiles")
        .select("id, role")
        .eq("id", parsed.data.targetId)
        .maybeSingle();
    if (!target) return fail("That profile is not available");
    if (target.role === viewer.role) return fail("You can only swipe on the other role");

    // Score computed here from stored profiles; the client never sends one.
    let score;
    if (viewer.role === "candidate") {
        const { data } = await supabase.from("referrer_profiles").select(REFERRER_COLUMNS).eq("user_id", target.id).maybeSingle();
        if (!data) return fail("That profile is not available");
        score = computeScore(viewer.profile, data);
    } else {
        const { data } = await supabase.from("candidate_profiles").select(CANDIDATE_COLUMNS).eq("user_id", target.id).maybeSingle();
        if (!data) return fail("That profile is not available");
        score = computeScore(data, viewer.profile);
    }

    let admin;
    try {
        admin = getAdminClient();
    } catch (error) {
        if (error instanceof SupabaseConfigError) return fail("Matching is unavailable until the server is configured.");
        throw error;
    }

    const { data, error } = await admin.rpc("record_swipe", {
        p_swiper: viewer.id,
        p_target: target.id,
        p_liked: parsed.data.liked,
        p_score: score.totalScore,
        p_breakdown: score.breakdown as unknown as Json,
    });
    if (error) {
        console.error("[swipe] record_swipe failed", error.message);
        return fail("Could not save your swipe");
    }
    const matched = data?.[0]?.matched ?? false;
    const matchId = data?.[0]?.match_id ?? null;

    await logEvent(viewer.id, matched ? "match_created" : "swipe", {
        targetId: target.id,
        liked: parsed.data.liked,
        score: score.totalScore,
        matchId,
    });

    if (matched) {
        revalidatePath("/candidate/matches");
        revalidatePath("/referrer/dashboard");
    }
    return { ok: true, matched, matchId };
}
