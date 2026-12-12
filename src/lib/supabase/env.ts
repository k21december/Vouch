/**
 * Supabase project configuration.
 *
 * Browser code can only see NEXT_PUBLIC_* values, and Next.js inlines those
 * at build time. Server code also accepts SUPABASE_URL / SUPABASE_ANON_KEY so
 * a runtime-only server variable still works after a build that did not have
 * the public variables set.
 *
 * The API URL is the project origin (https://<ref>.supabase.co), not the
 * Postgres connection string and not a /rest/v1 path.
 */

export class SupabaseConfigError extends Error {
    readonly reason = "not_configured" as const;

    constructor(message = "Supabase is not configured") {
        super(message);
        this.name = "SupabaseConfigError";
    }
}

export function normalizeSupabaseUrl(raw: string | undefined | null): string | null {
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^postgres(ql)?:\/\//i.test(trimmed)) return null;

    let candidate = trimmed.replace(/\/+$/, "");
    if (candidate.endsWith("/rest/v1")) {
        candidate = candidate.slice(0, -"/rest/v1".length);
    }

    try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
        if (parsed.username || parsed.password) return null;
        if (parsed.pathname !== "/" && parsed.pathname !== "") return null;
        if (parsed.search || parsed.hash) return null;
        return parsed.origin;
    } catch {
        return null;
    }
}

export function readAnonKey(
    ...candidates: Array<string | undefined>
): string | null {
    for (const candidate of candidates) {
        const key = candidate?.trim() ?? "";
        if (key.length >= 20) return key;
    }
    return null;
}

export function getBrowserSupabaseConfig(): { url: string; anonKey: string } {
    const url = normalizeSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
    const anonKey = readAnonKey(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    if (!url || !anonKey) {
        throw new SupabaseConfigError(
            "Set NEXT_PUBLIC_SUPABASE_URL to https://<project-ref>.supabase.co and set NEXT_PUBLIC_SUPABASE_ANON_KEY."
        );
    }
    return { url, anonKey };
}

export function getServerSupabaseConfig(): { url: string; anonKey: string } {
    const url = normalizeSupabaseUrl(
        process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
    );
    const anonKey = readAnonKey(
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        process.env.SUPABASE_ANON_KEY
    );
    if (!url || !anonKey) {
        throw new SupabaseConfigError(
            "Set NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) to https://<project-ref>.supabase.co and set the anon key."
        );
    }
    return { url, anonKey };
}

export function getServiceRoleKey(): string | null {
    return readAnonKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
}
