"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Heart, X } from "lucide-react";
import { toast } from "sonner";
import { getDeck, swipe } from "@/lib/discovery/actions";
import type { DeckCard } from "@/lib/discovery/deck";
import MatchModal from "./MatchModal";
import SwipeCard from "./SwipeCard";

const PREFETCH_AT = 3;

export default function SwipeDeck({
    initialCards,
    error,
    viewerName,
}: {
    initialCards: DeckCard[];
    error: string | null;
    viewerName: string;
}) {
    const [cards, setCards] = useState(initialCards);
    const [match, setMatch] = useState<{ matchId: string; otherName: string } | null>(null);
    // Ids swiped this session, so a prefetch that races an unsaved swipe can't bring a card back.
    const swiped = useRef(new Set<string>());
    const fetching = useRef(false);
    const [exhausted, setExhausted] = useState(false);

    const commit = useCallback(async (card: DeckCard, liked: boolean) => {
        swiped.current.add(card.id);
        setCards((current) => current.filter((c) => c.id !== card.id)); // optimistic
        let result: Awaited<ReturnType<typeof swipe>>;
        try {
            result = await swipe(card.id, liked);
        } catch {
            result = { ok: false, error: "Network error, try again" };
        }
        if ("error" in result) {
            swiped.current.delete(card.id);
            setCards((current) => (current.some((c) => c.id === card.id) ? current : [card, ...current]));
            toast.error(result.error);
            return;
        }
        if (result.matched && result.matchId) setMatch({ matchId: result.matchId, otherName: card.displayName });
    }, []);

    // Prefetch when 3 cards remain. Stops once a fetch brings nothing new.
    useEffect(() => {
        if (error || exhausted || fetching.current || cards.length > PREFETCH_AT) return;
        fetching.current = true;
        getDeck()
            .then((res) => {
                if (!("cards" in res)) return setExhausted(true);
                setCards((current) => {
                    const have = new Set(current.map((c) => c.id));
                    const fresh = res.cards.filter((c) => !have.has(c.id) && !swiped.current.has(c.id));
                    if (fresh.length === 0) setExhausted(true);
                    return [...current, ...fresh];
                });
            })
            .catch(() => setExhausted(true))
            .finally(() => {
                fetching.current = false;
            });
    }, [cards.length, error, exhausted]);

    const top = cards[0];

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (!top || match || e.defaultPrevented) return;
            const el = e.target as HTMLElement | null;
            if (el?.closest("input, textarea, select, [contenteditable]")) return;
            if (e.key === "ArrowLeft") commit(top, false);
            else if (e.key === "ArrowRight") commit(top, true);
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [top, match, commit]);

    return (
        <div className="mx-auto w-full max-w-[420px]">
            {error && (
                <p role="alert" className="mb-4 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/80">
                    {error}
                </p>
            )}

            {top ? (
                <>
                    <div className="relative h-[min(62dvh,520px)] w-full">
                        {/* Render the next card underneath so the stack has depth. */}
                        {cards.slice(0, 2).reverse().map((card) => (
                            <SwipeCard key={card.id} card={card} interactive={card.id === top.id} onDecide={(liked) => commit(card, liked)} />
                        ))}
                    </div>
                    <div className="mt-6 flex items-center justify-center gap-8">
                        <button
                            type="button"
                            aria-label={`Pass on ${top.displayName}`}
                            onClick={() => commit(top, false)}
                            className="flex h-16 w-16 items-center justify-center rounded-full border border-white/20 bg-white/5 text-rose-300 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
                        >
                            <X aria-hidden size={28} />
                        </button>
                        <button
                            type="button"
                            aria-label={`Like ${top.displayName}`}
                            onClick={() => commit(top, true)}
                            className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-rose-500 transition-colors hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
                        >
                            <Heart aria-hidden size={28} fill="currentColor" />
                        </button>
                    </div>
                    <p className="mt-3 hidden text-center text-xs text-white/40 md:block">Tip: ← pass, → like</p>
                </>
            ) : (
                !error && (
                    <div className="rounded-3xl border border-white/10 bg-white/[0.03] px-6 py-16 text-center">
                        <p className="text-lg text-white/80">You&apos;re all caught up.</p>
                        <p className="mt-2 text-sm text-white/50">New people show up here when they finish onboarding.</p>
                    </div>
                )
            )}

            <MatchModal match={match} viewerName={viewerName} onClose={() => setMatch(null)} />
        </div>
    );
}
