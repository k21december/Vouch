import { NextResponse, type NextRequest } from "next/server";

/** 303 so the browser follows a form POST with a GET. */
export function seeOther(request: NextRequest, path: string) {
    return NextResponse.redirect(new URL(path, request.url), 303);
}

/**
 * Refuse cross-site form posts (CSRF). Browsers always send Origin on a POST;
 * a request without one comes from a non-browser client, which can't carry a
 * victim's cookies, so it is allowed. Server actions do the same check built in.
 */
export function isSameOrigin(request: NextRequest): boolean {
    const origin = request.headers.get("origin");
    if (!origin) return true;
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    try {
        return new URL(origin).host === host;
    } catch {
        return false;
    }
}

export const crossSiteRefused = () => new NextResponse("Cross-site form post refused", { status: 403 });

/** Single string field from a form; anything else becomes undefined for zod to refuse. */
export function field(form: FormData, name: string): string | undefined {
    const v = form.get(name);
    return typeof v === "string" ? v : undefined;
}
