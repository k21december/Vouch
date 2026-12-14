"use server";

import { logEvent } from "@/lib/events/logEvent";
import { seedDemoData, type SeedResult } from "@/lib/seed/seed";
import { getAdminClient } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { fail } from "@/lib/validation/common";

// No arguments: nothing from the client to validate. Access is by allow-list.
export async function runSeed(): Promise<SeedResult> {
    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("Not authenticated");

    const allowed = (process.env.DEV_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (!allowed.includes(user.email?.toLowerCase() ?? "")) return fail("Not authorized");

    try {
        const result = await seedDemoData(getAdminClient(), process.env.DEMO_USER_PASSWORD ?? "");
        if (result.ok) await logEvent(user.id, "seed_ran", { usersCreated: result.usersCreated });
        return result;
    } catch (e) {
        console.error("[seed] failed", e instanceof Error ? e.message : e);
        return fail("Seeding failed; see the server log");
    }
}
