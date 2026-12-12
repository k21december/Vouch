"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "./database.types";
import { getBrowserSupabaseConfig } from "./env";

let browserClient: ReturnType<typeof createBrowserClient<Database>> | null = null;

export function createClient() {
    if (browserClient) return browserClient;
    const { url, anonKey } = getBrowserSupabaseConfig();
    browserClient = createBrowserClient<Database>(url, anonKey);
    return browserClient;
}
