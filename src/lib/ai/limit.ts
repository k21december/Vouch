export function underDailyCap(countToday: number, cap = 30): boolean {
    // The caller counts today's 'ai_call' rows in the events table (see actions.ts).
    return countToday < cap;
}