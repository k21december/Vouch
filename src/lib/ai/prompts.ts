export function toSafeProfile(p: Record<string, unknown>): Record<string, unknown> {
    const allowedKeys = [
        "role",
        "full_name",
        "headline",
        "title",
        "company",
        "seniority",
        "skills",
        "interests",
        "target_roles",
        "years_experience",
        "bio",
    ];
    const result: Record<string, unknown> = {};
    for (const key of allowedKeys) {
        if (key in p) {
            result[key] = p[key];
        }
    }
    return result;
}

export function matchExplanationPrompt(
    candidate: Record<string, unknown>,
    referrer: Record<string, unknown>,
    breakdown: { roleAlignment: number; riskReduction: number; intentFit: number }
): { system: string; user: string } {
    const safeCandidate = toSafeProfile(candidate);
    const safeReferrer = toSafeProfile(referrer);

    const system =
        "You are a concise matchmaker. Explain in 2-3 plain sentences why this candidate and referrer fit together. Cite the breakdown numbers directly. No markdown, no bullet points, no fluff.";

    const user = `Candidate: ${JSON.stringify(safeCandidate)}\nReferrer: ${JSON.stringify(safeReferrer)}\nBreakdown: roleAlignment=${breakdown.roleAlignment}, riskReduction=${breakdown.riskReduction}, intentFit=${breakdown.intentFit}`;

    return { system, user };
}

export function profileSuggestionPrompt(
    profile: Record<string, unknown>,
    role: string
): { system: string; user: string } {
    const safeProfile = toSafeProfile(profile);

    const system =
        "You are a career coach. Suggest at most 3 short, specific edits to improve this profile for the target role. Return a JSON array of strings. Each string is one edit suggestion. No extra text.";

    const user = `Profile: ${JSON.stringify(safeProfile)}\nTarget role: ${role}`;

    return { system, user };
}

export function replySuggestionPrompt(
    messages: { fromMe: boolean; body: string }[],
    myRole: string
): { system: string; user: string } {
    const last10 = messages.slice(-10);

    const system =
        "You are a helpful assistant. Suggest 3 short reply options for the user. Return a JSON array of strings. Each string is one reply option. No extra text.";

    const conversation = last10
        .map((m) => (m.fromMe ? `Me: ${m.body}` : `Them: ${m.body}`))
        .join("\n");

    const user = `My role: ${myRole}\nConversation:\n${conversation}`;

    return { system, user };
}