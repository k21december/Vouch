import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getServerSupabaseConfig, SupabaseConfigError } from "@/lib/supabase/env";
import { homeForRole } from "@/lib/auth/safeNext";

const PROTECTED_PREFIXES = [
    "/onboarding",
    "/candidate",
    "/referrer",
    "/admin",
    "/discover",
    "/matches",
    "/settings",
    "/portfolio",
    "/requests",
    "/chats",
    "/post-job",
    "/profile",
    "/reset-password",
];

// Signed-in users without a role may stay here: finishing onboarding, or a password reset.
const ROLE_OPTIONAL = ["/onboarding", "/reset-password"];

const AUTH_PAGES = ["/login", "/signup"];

// Next 16 name for middleware. Refreshes the session cookie on every page and
// guards protected prefixes.
export async function proxy(request: NextRequest) {
    let supabaseResponse = NextResponse.next({ request });
    const { pathname } = request.nextUrl;
    const isProtected = PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
    const isAuthPage = AUTH_PAGES.some((prefix) => pathname.startsWith(prefix));

    const redirectTo = (path: string, next?: string) => {
        const url = request.nextUrl.clone();
        url.pathname = path;
        url.search = "";
        if (next) url.searchParams.set("next", next);
        const response = NextResponse.redirect(url);
        // Keep any refreshed session cookies on the redirect.
        supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
        return response;
    };
    const sendToLogin = () => redirectTo("/login", pathname + request.nextUrl.search);

    try {
        const { url, anonKey } = getServerSupabaseConfig();
        const supabase = createServerClient(url, anonKey, {
            cookies: {
                getAll() {
                    return request.cookies.getAll();
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value }) =>
                        request.cookies.set(name, value)
                    );
                    supabaseResponse = NextResponse.next({ request });
                    cookiesToSet.forEach(({ name, value, options }) =>
                        supabaseResponse.cookies.set(name, value, options)
                    );
                },
            },
        });

        const {
            data: { user },
        } = await supabase.auth.getUser();

        if (!user) return isProtected ? sendToLogin() : supabaseResponse;

        const needsRole = isProtected && !ROLE_OPTIONAL.some((prefix) => pathname.startsWith(prefix));
        if (isAuthPage || needsRole) {
            const { data: profile } = await supabase
                .from("profiles")
                .select("role")
                .eq("id", user.id)
                .maybeSingle();
            if (isAuthPage) return redirectTo(homeForRole(profile?.role));
            if (!profile?.role) return redirectTo("/onboarding");
        }
    } catch (error) {
        const configured = !(error instanceof SupabaseConfigError);
        console.error(
            "[middleware] supabase unavailable",
            configured ? "unreachable" : "not_configured"
        );
        if (isProtected) return sendToLogin();
        return supabaseResponse;
    }

    return supabaseResponse;
}

export const config = {
    matcher: [
        "/((?!_next/static|_next/image|favicon.ico|api/).*)",
    ],
};
