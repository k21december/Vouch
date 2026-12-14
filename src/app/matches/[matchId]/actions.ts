"use server";

import { createServerSupabase } from "@/lib/supabase/server";
import { SendMessageSchema } from "@/lib/validation/chat";
import { fail, parse } from "@/lib/validation/common";

/**
 * Inserts with the user's own session, so RLS decides: only a participant of
 * an accepted match can post, and only as themselves. The DB CHECK repeats the
 * length rule. The other person gets the row through Realtime.
 */
export async function sendMessage(matchId: string, body: string) {
    const parsed = parse(SendMessageSchema, { matchId, body });
    if (!parsed.ok) return parsed;

    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("Not authenticated");

    const { data, error } = await supabase
        .from("chat_messages")
        .insert({ match_id: parsed.data.matchId, sender_id: user.id, content: parsed.data.body })
        .select("id, sender_id, content, created_at")
        .single();
    if (error) {
        // 42501: RLS refused (not a participant, or the match isn't accepted).
        if (error.code === "42501") return fail("You can't send messages in this chat");
        console.error("[chat] insert failed", error.code, error.message);
        return fail("Could not send your message");
    }
    return { ok: true as const, message: data };
}
