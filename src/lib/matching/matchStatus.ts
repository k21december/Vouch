export type MatchResponse = "pending" | "accepted" | "declined";
export type MatchStatus = "pending" | "accepted" | "declined";

/**
 * Mirrors public.derive_match_status in
 * supabase/migrations/0005_jobs_chat_visibility.sql.
 * A match is accepted only when both people have accepted.
 */
export function deriveMatchStatus(
    candidateResponse: MatchResponse,
    referrerResponse: MatchResponse
): MatchStatus {
    if (candidateResponse === "declined" || referrerResponse === "declined") {
        return "declined";
    }
    if (candidateResponse === "accepted" && referrerResponse === "accepted") {
        return "accepted";
    }
    return "pending";
}
