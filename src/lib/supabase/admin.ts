import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { getServerSupabaseConfig, getServiceRoleKey, SupabaseConfigError } from "./env";

let cached: SupabaseClient<Database> | null = null;

/**
 * Service-role client. Created on first use so missing server secrets do not
 * crash unrelated routes (or the production build) at import time.
 */
export function getAdminClient(): SupabaseClient<Database> {
    if (cached) return cached;

    const serviceRoleKey = getServiceRoleKey();
    if (!serviceRoleKey) {
        throw new SupabaseConfigError(
            "SUPABASE_SERVICE_ROLE_KEY is required for admin operations"
        );
    }

    let url: string;
    try {
        url = getServerSupabaseConfig().url;
    } catch {
        throw new SupabaseConfigError(
            "SUPABASE_SERVICE_ROLE_KEY is required for admin operations"
        );
    }

    cached = createClient<Database>(url, serviceRoleKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    });
    return cached;
}
