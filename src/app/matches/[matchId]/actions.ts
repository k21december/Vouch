"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabase } from "@/lib/supabase/server";

const MessageSchema = z.object({
    matchId: z.string().uuid(),
    content: z.string().trim().min(1).max(4000),
});

export async function sendChatMessage(matchId: string, content: string) {
    const parsed = MessageSchema.safeParse({ matchId, content });
    if (!parsed.success) return { error: "Message must be 1–4000 characters" };

    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { error: "Not authenticated" };

    const { data: match } = await supabase
        .from("matches")
        .select("id, status, candidate_id, referrer_id")
        .eq("id", parsed.data.matchId)
        .maybeSingle();

    if (!match) return { error: "Match not found" };
    if (user.id !== match.candidate_id && user.id !== match.referrer_id) {
        return { error: "Not allowed" };
    }
    if (match.status !== "accepted") {
        return { error: "Chat opens after both sides accept" };
    }

    const { data, error } = await supabase
        .from("chat_messages")
        .insert({
            match_id: match.id,
            sender_id: user.id,
            content: parsed.data.content,
        })
        .select("id, sender_id, content, created_at")
        .single();

    if (error) return { error: error.message };

    revalidatePath(`/matches/${match.id}`);
    return { message: data };
}
