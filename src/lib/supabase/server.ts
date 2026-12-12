import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "./database.types";
import { getServerSupabaseConfig } from "./env";

export async function createServerSupabase() {
    // cookies() first: it marks the route dynamic, so a missing config at build
    // time can't fail static prerendering of auth-only pages.
    const cookieStore = await cookies();
    const { url, anonKey } = getServerSupabaseConfig();

    return createServerClient<Database>(url, anonKey, {
        cookies: {
            getAll() {
                return cookieStore.getAll();
            },
            setAll(cookiesToSet) {
                try {
                    cookiesToSet.forEach(({ name, value, options }) =>
                        cookieStore.set(name, value, options)
                    );
                } catch {
                    // setAll from a Server Component can be ignored when middleware
                    // is already refreshing the session.
                }
            },
        },
    });
}
