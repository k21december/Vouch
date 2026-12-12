import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getServerSupabaseConfig, SupabaseConfigError } from "@/lib/supabase/env";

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
];

const AUTH_PAGES = ["/login", "/signup"];

export async function middleware(request: NextRequest) {
    let supabaseResponse = NextResponse.next({ request });
    const { pathname } = request.nextUrl;
    const isProtected = PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
    const isAuthPage = AUTH_PAGES.some((prefix) => pathname.startsWith(prefix));

    const sendToLogin = () => {
        const url = request.nextUrl.clone();
        url.pathname = "/login";
        return NextResponse.redirect(url);
    };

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

        if (!user && isProtected) {
            return sendToLogin();
        }

        if (user && isAuthPage) {
            const { data: profile } = await supabase
                .from("profiles")
                .select("role")
                .eq("id", user.id)
                .single();

            const redirectUrl = request.nextUrl.clone();
            if (!profile?.role) {
                redirectUrl.pathname = "/onboarding";
            } else if (profile.role === "candidate") {
                redirectUrl.pathname = "/candidate";
            } else {
                redirectUrl.pathname = "/referrer";
            }
            return NextResponse.redirect(redirectUrl);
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
