export function displayName(
    profile: {
        full_name?: string | null;
        first_name?: string | null;
        last_name?: string | null;
    } | null
    | undefined
): string {
    if (!profile) return "Unknown";
    const full = profile.full_name?.trim();
    if (full) return full;
    const joined = `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim();
    return joined || "Unknown";
}
