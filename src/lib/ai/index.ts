import { complete } from "./client-core.ts";
import {
    matchExplanationPrompt,
    profileSuggestionPrompt,
    replySuggestionPrompt,
} from "./prompts.ts";

export interface ExplainMatchDeps {
    complete?: typeof complete;
}

export interface SuggestProfileEditsDeps {
    complete?: typeof complete;
}

export interface SuggestRepliesDeps {
    complete?: typeof complete;
}

function parseJsonArray(text: string): string[] {
    try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
            return parsed
                .filter((item) => typeof item === "string")
                .map((item) => item.trim())
                .filter((item) => item.length > 0)
                .slice(0, 3)
                .map((item) => (item.length > 200 ? item.slice(0, 200) : item));
        }
    } catch {
        // fall through to line-based parsing
    }

    return text
        .split("\n")
        .map((line) => line.replace(/^[\s•\-*]+/, "").trim())
        .filter((line) => line.length > 0)
        .slice(0, 3)
        .map((item) => (item.length > 200 ? item.slice(0, 200) : item));
}

export async function explainMatch(
    candidate: Record<string, unknown>,
    referrer: Record<string, unknown>,
    breakdown: { roleAlignment: number; riskReduction: number; intentFit: number },
    deps: ExplainMatchDeps = {}
): Promise<string> {
    const { system, user } = matchExplanationPrompt(candidate, referrer, breakdown);
    const result = await (deps.complete || complete)({ system, user, maxTokens: 200 });

    if (result) {
        return result.trim();
    }

    const entries = Object.entries(breakdown) as Array<[keyof typeof breakdown, number]>;
    const [strongestKey, strongestValue] = entries.reduce((a, b) =>
        a[1] >= b[1] ? a : b
    );

    const labels: Record<string, string> = {
        roleAlignment: "role alignment",
        riskReduction: "risk reduction",
        intentFit: "intent fit",
    };

    const label = labels[strongestKey] || strongestKey;
    return `This match scores highest on ${label} (${strongestValue.toFixed(2)}), indicating a strong fit between the candidate's background and the referrer's needs.`;
}

export async function suggestProfileEdits(
    profile: Record<string, unknown>,
    role: string,
    deps: SuggestProfileEditsDeps = {}
): Promise<string[]> {
    const { system, user } = profileSuggestionPrompt(profile, role);
    const result = await (deps.complete || complete)({ system, user, maxTokens: 300 });

    if (result) {
        return parseJsonArray(result);
    }

    const safe = profile;
    const tips: string[] = [];

    if (!safe.headline || String(safe.headline).trim() === "") {
        tips.push("Add a clear headline that summarizes your expertise and target role.");
    }
    const skills = (safe.skills as string[]) || [];
    if (skills.length < 3) {
        tips.push("List at least 3 relevant skills to improve discoverability.");
    }
    if (!safe.bio || String(safe.bio).trim() === "") {
        tips.push("Write a short bio highlighting your impact and what you're looking for.");
    }

    return tips.slice(0, 3);
}

export async function suggestReplies(
    messages: { fromMe: boolean; body: string }[],
    myRole: string,
    deps: SuggestRepliesDeps = {}
): Promise<string[]> {
    const { system, user } = replySuggestionPrompt(messages, myRole);
    const result = await (deps.complete || complete)({ system, user, maxTokens: 200 });

    if (result) {
        return parseJsonArray(result);
    }

    return [
        "Thanks for reaching out! I'd love to learn more.",
        "Appreciate the message. What role did you have in mind?",
        "Happy to chat further. When works for a quick call?",
    ];
}