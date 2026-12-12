"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { sendChatMessage } from "./actions";

export interface ChatMessage {
    id: string;
    sender_id: string;
    content: string;
    created_at: string;
}

export default function ChatRoom({
    matchId,
    userId,
    initialMessages,
}: {
    matchId: string;
    userId: string;
    initialMessages: ChatMessage[];
}) {
    const [messages, setMessages] = useState(initialMessages);
    const [draft, setDraft] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [sending, setSending] = useState(false);

    useEffect(() => {
        let supabase: ReturnType<typeof createClient>;
        try {
            supabase = createClient();
        } catch {
            return;
        }

        const channel = supabase
            .channel(`match-chat-${matchId}`)
            .on(
                "postgres_changes",
                {
                    event: "INSERT",
                    schema: "public",
                    table: "chat_messages",
                    filter: `match_id=eq.${matchId}`,
                },
                (payload) => {
                    const row = payload.new as ChatMessage;
                    if (!row?.id) return;
                    setMessages((current) =>
                        current.some((message) => message.id === row.id) ? current : [...current, row]
                    );
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [matchId]);

    async function onSubmit(event: React.FormEvent) {
        event.preventDefault();
        const content = draft.trim();
        if (!content) return;
        setSending(true);
        setError(null);
        const result = await sendChatMessage(matchId, content);
        setSending(false);
        if (result.error || !result.message) {
            setError(result.error ?? "Could not send");
            return;
        }
        setDraft("");
        setMessages((current) =>
            current.some((message) => message.id === result.message.id)
                ? current
                : [...current, result.message]
        );
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="flex min-h-80 flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                {messages.length === 0 && (
                    <p className="text-sm text-white/40">No messages yet. Say hello.</p>
                )}
                {messages.map((message) => {
                    const mine = message.sender_id === userId;
                    return (
                        <div key={message.id} className={mine ? "self-end" : "self-start"}>
                            <p
                                className={`max-w-md rounded-2xl px-3 py-2 text-sm ${
                                    mine ? "bg-white text-black" : "bg-white/10 text-white"
                                }`}
                            >
                                {message.content}
                            </p>
                        </div>
                    );
                })}
            </div>
            <form onSubmit={onSubmit} className="flex gap-2">
                <input
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    maxLength={4000}
                    placeholder="Write a message"
                    className="flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white outline-none"
                />
                <button
                    type="submit"
                    disabled={sending || draft.trim().length === 0}
                    className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
                >
                    Send
                </button>
            </form>
            {error && <p className="text-sm text-red-300">{error}</p>}
        </div>
    );
}
