import { underDailyCap } from "./limit.ts";

export type AiDecision = { kind: "cached"; text: string } | { kind: "capped" } | { kind: "generate" };

/**
 * What an AI server action should do. A cached text wins (free, and both people
 * see the same explanation). Otherwise over the cap → fallback, else call the model.
 */
export function decideAi(cached: string | null | undefined, countToday: number, cap?: number): AiDecision {
    if (cached && cached.trim()) return { kind: "cached", text: cached };
    if (!underDailyCap(countToday, cap)) return { kind: "capped" };
    return { kind: "generate" };
}

/** Start of the current UTC day, the window the daily cap counts over. */
export function startOfUtcDay(now = new Date()): string {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}
