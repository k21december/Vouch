"use client";

import { useState } from "react";
import Link from "next/link";
import { swipe } from "@/lib/discovery/actions";
import type { DeckCard } from "@/lib/discovery/deck";

// Plain list with Like/Pass buttons. Phase 4 replaces this with the swipe deck.
export default function DeckList({ cards, error }: { cards: DeckCard[]; error: string | null }) {
    const [remaining, setRemaining] = useState(cards);
    const [pendingId, setPendingId] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(error);
    const [matchId, setMatchId] = useState<string | null>(null);

    async function decide(card: DeckCard, liked: boolean) {
        setPendingId(card.id);
        setMessage(null);
        const result = await swipe(card.id, liked);
        setPendingId(null);
        if ("error" in result) {
            setMessage(result.error);
            return;
        }
        setRemaining((current) => current.filter((c) => c.id !== card.id));
        if (result.matched) {
            setMatchId(result.matchId);
            setMessage(`It's a match with ${card.displayName}.`);
        }
    }

    return (
        <div className="flex flex-col gap-4">
            {message && (
                <p role="status" className="rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-sm text-white/80">
                    {message}
                    {matchId && (
                        <Link href={`/matches/${matchId}`} className="ml-2 underline">
                            Open chat
                        </Link>
                    )}
                </p>
            )}

            {remaining.length === 0 && !error && (
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-12 text-center">
                    <p className="text-white/70">No one new right now.</p>
                    <p className="mt-2 text-sm text-white/40">New profiles show up here when people finish onboarding.</p>
                </div>
            )}

            {remaining.map((card) => (
                <article key={card.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <h2 className="text-xl font-semibold text-white">{card.displayName}</h2>
                            <p className="mt-1 text-sm text-white/50">
                                {[card.title, card.company, card.seniority].filter(Boolean).join(" · ")}
                            </p>
                            {card.headline && <p className="mt-1 text-sm text-white/40">{card.headline}</p>}
                        </div>
                        <p className="text-lg font-semibold text-white/80" aria-label="Fit score">
                            {Math.round(card.score * 100)}
                        </p>
                    </div>

                    {card.tags.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-2">
                            {card.tags.map((tag, i) => (
                                <span key={`${tag}-${i}`} className="rounded-md bg-indigo-400/10 px-2 py-1 text-xs text-indigo-200">
                                    {tag}
                                </span>
                            ))}
                        </div>
                    )}

                    {card.jobs.length > 0 && (
                        <ul className="mt-4 text-sm text-white/60">
                            {card.jobs.map((job, i) => (
                                <li key={i}>
                                    Hiring: {job.title} at {job.company}
                                </li>
                            ))}
                        </ul>
                    )}

                    <p className="mt-3 text-xs text-white/40">
                        Role {Math.round(card.breakdown.roleAlignment * 100)}% · Risk {Math.round(card.breakdown.riskReduction * 100)}% · Intent{" "}
                        {Math.round(card.breakdown.intentFit * 100)}%
                    </p>

                    <div className="mt-5 flex gap-3">
                        <button
                            type="button"
                            disabled={pendingId !== null}
                            onClick={() => decide(card, false)}
                            className="flex-1 rounded-xl border border-white/20 px-4 py-2 text-sm font-semibold text-white/80 disabled:opacity-50"
                        >
                            Pass
                        </button>
                        <button
                            type="button"
                            disabled={pendingId !== null}
                            onClick={() => decide(card, true)}
                            className="flex-1 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
                        >
                            {pendingId === card.id ? "Saving…" : "Like"}
                        </button>
                    </div>
                </article>
            ))}
        </div>
    );
}
