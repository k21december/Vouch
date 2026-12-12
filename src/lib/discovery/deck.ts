import { computeScore, type ScoreBreakdown } from "../matching/score.ts";
import { displayName } from "../profile/displayName.ts";
import type { Database, Json } from "../supabase/database.types.ts";

type Tables = Database["public"]["Tables"];
export type Role = "candidate" | "referrer";

// Row shapes match the column lists in ./columns.ts (no email/phone).
export type PoolProfile = Pick<
    Tables["profiles"]["Row"],
    "id" | "role" | "full_name" | "first_name" | "last_name" | "headline" | "company" | "settings"
>;
export type CandidateFields = Pick<
    Tables["candidate_profiles"]["Row"],
    "user_id" | "seniority" | "skills" | "domains" | "intent_role" | "intent_role_custom" | "impact_score"
>;
export type ReferrerFields = Pick<
    Tables["referrer_profiles"]["Row"],
    "user_id" | "company" | "job_title" | "seniority" | "refer_roles" | "prefer_skills" | "prefer_domains"
>;
export type JobFields = Pick<Tables["jobs"]["Row"], "title" | "company">;

export interface PoolEntry {
    profile: PoolProfile;
    candidate?: CandidateFields | null;
    referrer?: ReferrerFields | null;
    jobs?: JobFields[];
}

export interface DeckCard {
    id: string;
    role: Role;
    displayName: string;
    headline: string | null;
    company: string | null;
    title: string | null;
    seniority: string;
    tags: string[];
    jobs: JobFields[];
    score: number;
    breakdown: ScoreBreakdown;
}

export function isHidden(settings: Json): boolean {
    return (
        typeof settings === "object" &&
        settings !== null &&
        !Array.isArray(settings) &&
        settings.profile_visible === false
    );
}

export function buildDeck(
    viewerRole: Role,
    viewerProfile: CandidateFields | ReferrerFields,
    pool: PoolEntry[],
    swipedIds: Iterable<string>,
    limit = 20
): DeckCard[] {
    const swiped = new Set(swipedIds);
    const cards: DeckCard[] = [];

    for (const { profile, candidate, referrer, jobs = [] } of pool) {
        if (profile.id === viewerProfile.user_id || swiped.has(profile.id)) continue;
        if (profile.role === viewerRole || isHidden(profile.settings)) continue;

        if (viewerRole === "candidate") {
            // No role row = not onboarded; record_swipe would fail its foreign key.
            if (!referrer) continue;
            const { totalScore, breakdown } = computeScore(viewerProfile as CandidateFields, referrer);
            cards.push({
                id: profile.id,
                role: "referrer",
                displayName: displayName(profile),
                headline: profile.headline,
                company: referrer.company || profile.company,
                title: referrer.job_title || null,
                seniority: referrer.seniority,
                tags: [...referrer.refer_roles, ...referrer.prefer_skills],
                jobs,
                score: totalScore,
                breakdown,
            });
        } else {
            if (!candidate) continue;
            const { totalScore, breakdown } = computeScore(candidate, viewerProfile as ReferrerFields);
            cards.push({
                id: profile.id,
                role: "candidate",
                displayName: displayName(profile),
                headline: profile.headline,
                company: profile.company,
                title: candidate.intent_role_custom || candidate.intent_role || null,
                seniority: candidate.seniority,
                tags: [...candidate.skills, ...candidate.domains],
                jobs: [],
                score: totalScore,
                breakdown,
            });
        }
    }

    cards.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return cards.slice(0, limit);
}
