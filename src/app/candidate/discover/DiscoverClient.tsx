"use client";

import { useState } from "react";
import Link from "next/link";
import { expressInterest } from "./actions";

export interface DiscoverCard {
    key: string;
    referrerId: string;
    jobId: string | null;
    title: string;
    company: string;
    description: string;
    location: string | null;
    salary: string | null;
    requirements: string[];
    jobUrl: string | null;
    referrerName: string;
    referrerTitle: string;
    requested: boolean;
}

export default function DiscoverClient({
    cards,
    setupMessage,
}: {
    cards: DiscoverCard[];
    setupMessage: string | null;
}) {
    const [requestedReferrers, setRequestedReferrers] = useState<Set<string>>(
        () => new Set(cards.filter((card) => card.requested).map((card) => card.referrerId))
    );
    const [pendingKey, setPendingKey] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    async function requestIntro(card: DiscoverCard) {
        setError(null);
        setPendingKey(card.key);
        const result = await expressInterest(card.referrerId, card.jobId);
        setPendingKey(null);
        if (result.error) {
            setError(result.error);
            return;
        }
        setRequestedReferrers((current) => new Set(current).add(card.referrerId));
    }

    return (
        <div className="mx-auto max-w-3xl">
            <header className="mb-8">
                <h1 className="text-3xl font-bold tracking-tight text-white">Find a referrer</h1>
                <p className="mt-2 text-white/50">
                    Request an intro. A match is created from your profile and the referrer&apos;s preferences, then both of you accept or decline.
                </p>
            </header>

            {setupMessage && (
                <p className="mb-6 rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">
                    {setupMessage}
                </p>
            )}

            {error && (
                <p className="mb-6 rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-300">
                    {error}
                </p>
            )}

            {cards.length === 0 && !setupMessage && (
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-12 text-center">
                    <p className="text-white/70">No referrers are available yet.</p>
                    <p className="mt-2 text-sm text-white/40">
                        When a referrer finishes their profile or posts a job, it shows up here.
                    </p>
                </div>
            )}

            <div className="flex flex-col gap-4">
                {cards.map((card) => {
                    const isRequested = requestedReferrers.has(card.referrerId);
                    const isPending = pendingKey === card.key;
                    return (
                        <article
                            key={card.key}
                            className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"
                        >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <h2 className="text-xl font-semibold text-white">{card.title}</h2>
                                    <p className="mt-1 text-sm text-white/50">
                                        {card.company}
                                        {card.location ? ` · ${card.location}` : ""}
                                        {card.salary ? ` · ${card.salary}` : ""}
                                    </p>
                                </div>
                                <p className="text-sm text-white/70">
                                    {card.referrerName}
                                    <span className="block text-xs text-white/40">{card.referrerTitle}</span>
                                </p>
                            </div>

                            <p className="mt-4 text-sm leading-relaxed text-white/70">{card.description}</p>

                            {card.requirements.length > 0 && (
                                <div className="mt-4 flex flex-wrap gap-2">
                                    {card.requirements.map((requirement) => (
                                        <span
                                            key={requirement}
                                            className="rounded-md bg-indigo-400/10 px-2 py-1 text-xs text-indigo-200"
                                        >
                                            {requirement}
                                        </span>
                                    ))}
                                </div>
                            )}

                            <div className="mt-5 flex flex-wrap items-center gap-3">
                                <button
                                    type="button"
                                    disabled={isRequested || isPending}
                                    onClick={() => requestIntro(card)}
                                    className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-black disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {isRequested ? "Intro requested" : isPending ? "Requesting…" : "Request intro"}
                                </button>
                                {isRequested && (
                                    <Link href="/candidate/matches" className="text-sm text-white/50 underline">
                                        View matches
                                    </Link>
                                )}
                                {card.jobUrl && (
                                    <a
                                        href={card.jobUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-sm text-white/50 underline"
                                    >
                                        Job link
                                    </a>
                                )}
                            </div>
                        </article>
                    );
                })}
            </div>
        </div>
    );
}
