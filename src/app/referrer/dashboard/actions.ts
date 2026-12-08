"use server";

import { respondToMatch } from "@/lib/matching/actions";

export async function acceptMatch(formData: FormData) {
    const matchId = String(formData.get("matchId") ?? "");
    return respondToMatch(matchId, "accepted");
}

export async function declineMatch(formData: FormData) {
    const matchId = String(formData.get("matchId") ?? "");
    const reason = String(formData.get("reason") ?? "");
    return respondToMatch(matchId, "declined", reason);
}
