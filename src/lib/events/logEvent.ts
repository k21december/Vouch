import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

export async function logEvent(
    userId: string | null,
    type: string,
    payload: Record<string, unknown> = {}
): Promise<void> {
    try {
        const admin = getAdminClient();
        const { error } = await admin.from("events").insert({
            user_id: userId,
            type,
            payload: payload as unknown as Json,
        });

        if (error) {
            console.error(`[logEvent] Failed to log "${type}":`, error.message);
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : "unknown";
        console.error(`[logEvent] Failed to log "${type}":`, message);
    }
}
