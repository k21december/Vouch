import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "./database.types";
import { getServerSupabaseConfig } from "./env";

export async function createServerSupabase() {
    const { url, anonKey } = getServerSupabaseConfig();
    const cookieStore = await cookies();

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
