export function underDailyCap(countToday: number, cap = 30): boolean {
    // The caller counts today's 'ai_call' rows in the events table.
    // Phase 4 will wire the database count here.
    return countToday < cap;
}