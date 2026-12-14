"use client";

import { useEffect, useRef, useState } from "react";
import { Send, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getReplySuggestions } from "@/lib/ai/actions";
import { SendMessageSchema } from "@/lib/validation/chat";
import { sendMessage } from "./actions";

export interface ChatMessage {
    id: string;
    sender_id: string;
    content: string;
    created_at: string;
}

function timeOf(iso: string) {
    return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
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
    // Realtime can be down (it isn't run in the local stack). Messages still load on reload.
    const [liveDown, setLiveDown] = useState(false);
    const [draft, setDraft] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const [chips, setChips] = useState<string[]>([]);
    const [loadingChips, setLoadingChips] = useState(false);
    const endRef = useRef<HTMLLIElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);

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
            .subscribe((status) => {
                if (status === "SUBSCRIBED") setLiveDown(false);
                if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setLiveDown(true);
            });

        // Unsubscribe on unmount so leaving the page doesn't leave a socket listener behind.
        return () => {
            supabase.removeChannel(channel);
        };
    }, [matchId]);

    // Autoscroll to the newest message.
    useEffect(() => {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        endRef.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" });
    }, [messages.length]);

    async function loadChips() {
        setLoadingChips(true);
        try {
            const result = await getReplySuggestions(matchId);
            if ("suggestions" in result) setChips(result.suggestions);
        } catch {
            // chips are optional
        } finally {
            setLoadingChips(false);
        }
    }

    // One set of chips on open; more only when asked, so the daily AI cap isn't spent per message.
    useEffect(() => {
        loadChips();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [matchId]);

    async function send() {
        if (sending) return;
        // Same zod rule the server action runs, so an empty or too-long message
        // gets a visible reason instead of a silently disabled button.
        const check = SendMessageSchema.shape.body.safeParse(draft);
        if (!check.success) {
            setError(check.error.issues[0].message);
            return;
        }
        const content = check.data;
        setSending(true);
        setError(null);
        const result = await sendMessage(matchId, content).catch(() => ({ ok: false as const, error: "Network error" }));
        setSending(false);
        if (!result.ok) {
            setError(result.error);
            return;
        }
        const sent = result.message;
        setDraft("");
        setChips([]);
        setMessages((current) => (current.some((message) => message.id === sent.id) ? current : [...current, sent]));
    }

    function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
        // Enter sends, Shift+Enter is a newline. Skip while an IME is composing.
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send();
        }
    }

    function fillFromChip(text: string) {
        setDraft(text); // fill only; the person decides whether to send
        inputRef.current?.focus();
    }

    return (
        <div>
            {liveDown && (
                <p role="status" className="mb-3 rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-2 text-sm text-amber-100">
                    Live updates are unavailable. Reload to see new messages from your match.
                </p>
            )}
            <ol className="flex flex-col gap-3 pb-44" aria-live="polite" aria-label="Messages">
                {messages.length === 0 && <li className="text-sm text-white/40">No messages yet. Say hello.</li>}
                {messages.map((message) => {
                    const mine = message.sender_id === userId;
                    return (
                        <li key={message.id} className={`flex max-w-[80%] flex-col ${mine ? "items-end self-end" : "items-start self-start"}`}>
                            <p
                                className={`whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                                    mine ? "rounded-br-md bg-white text-black" : "rounded-bl-md bg-white/10 text-white"
                                }`}
                            >
                                {message.content}
                            </p>
                            <time dateTime={message.created_at} suppressHydrationWarning className="mt-1 px-1 text-[11px] text-white/40">
                                {timeOf(message.created_at)}
                            </time>
                        </li>
                    );
                })}
                <li ref={endRef} aria-hidden />
            </ol>

            <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#0b1220]/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur">
                <div className="mx-auto max-w-2xl">
                    <div className="mb-2 flex gap-2 overflow-x-auto" aria-label="Suggested replies">
                        {chips.map((chip) => (
                            <button
                                key={chip}
                                type="button"
                                onClick={() => fillFromChip(chip)}
                                className="shrink-0 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/80 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
                            >
                                {chip}
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={loadChips}
                            disabled={loadingChips}
                            aria-label="Suggest replies"
                            className="flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs text-white/50 hover:text-white disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-white"
                        >
                            <Sparkles aria-hidden size={14} />
                            {loadingChips ? "Thinking…" : chips.length ? "" : "Suggest"}
                        </button>
                    </div>
                    <form
                        onSubmit={(event) => {
                            event.preventDefault();
                            send();
                        }}
                        className="flex items-end gap-2"
                    >
                        <label htmlFor="chat-input" className="sr-only">Message</label>
                        <textarea
                            id="chat-input"
                            ref={inputRef}
                            rows={1}
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            onKeyDown={onKeyDown}
                            placeholder="Write a message"
                            className="max-h-32 min-h-11 flex-1 resize-none rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-2.5 text-base text-white outline-none focus-visible:border-white/40"
                        />
                        <button
                            type="submit"
                            aria-label="Send"
                            disabled={sending}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-black disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                        >
                            <Send aria-hidden size={18} />
                        </button>
                    </form>
                    {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
                </div>
            </div>
        </div>
    );
}
