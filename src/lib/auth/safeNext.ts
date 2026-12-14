/**
 * Returns `next` if it is a same-origin relative path, else null. Used for
 * ?next= after login and on email links, so they can't bounce a user to
 * another site (open redirect).
 */
export function safeNext(next: unknown): string | null {
    if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//")) return null;
    // Browsers read "\" as "/" and drop tabs/newlines, so "/\evil.com" or "/\t/evil.com" would leave the site.
    if (/[\\\x00-\x1f\x7f]/.test(next)) return null;
    const base = "http://vouch.invalid";
    let url: URL;
    try {
        url = new URL(next, base);
    } catch {
        return null;
    }
    if (url.origin !== base) return null;
    return url.pathname + url.search + url.hash;
}

/** Where a signed-in user belongs, by role. No role yet means onboarding. */
export function homeForRole(role: string | null | undefined): string {
    if (role === "candidate") return "/candidate";
    if (role === "referrer") return "/referrer";
    return "/onboarding";
}
