"use client";

import { useRef, useState } from "react";
import type { DeckCard } from "@/lib/discovery/deck";
import { decide, transformFor } from "./gesture";

const WHY: Record<keyof DeckCard["breakdown"], string> = {
    roleAlignment: "Skills and roles line up",
    riskReduction: "Seniority and track record fit",
    intentFit: "Wants the kind of role on offer",
};

/** One line from the strongest part of the score breakdown. */
function whyLine(breakdown: DeckCard["breakdown"]): string {
    const [key, value] = (Object.entries(breakdown) as [keyof typeof WHY, number][]).reduce((a, b) => (b[1] > a[1] ? b : a));
    return `${WHY[key]} (${Math.round(value * 100)}%)`;
}

export default function SwipeCard({
    card,
    onDecide,
    interactive,
}: {
    card: DeckCard;
    onDecide: (liked: boolean) => void;
    interactive: boolean;
}) {
    const [dx, setDx] = useState(0);
    const [dragging, setDragging] = useState(false);
    const start = useRef<{ x: number; width: number } | null>(null);

    function onPointerDown(e: React.PointerEvent<HTMLElement>) {
        if (!interactive || e.button !== 0) return;
        // Capture keeps move/up events coming even when the finger leaves the card.
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, width: e.currentTarget.offsetWidth };
        setDragging(true);
    }

    function onPointerMove(e: React.PointerEvent<HTMLElement>) {
        if (start.current) setDx(e.clientX - start.current.x);
    }

    function onPointerEnd() {
        if (!start.current) return;
        const result = decide(dx, start.current.width);
        start.current = null;
        setDragging(false);
        if (result === "none") setDx(0); // spring back via the CSS transition
        else onDecide(result === "like");
    }

    const meta = [card.title, card.company, card.seniority].filter(Boolean).join(" · ");
    const hint = Math.min(1, Math.abs(dx) / 120);

    return (
        <article
            aria-label={`${card.displayName}, ${Math.round(card.score * 100)}% match`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            style={{ transform: transformFor(dx), touchAction: "pan-y" }}
            className={`absolute inset-0 flex select-none flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#101826] p-6 shadow-2xl ${
                interactive ? "cursor-grab active:cursor-grabbing" : "pointer-events-none scale-[0.96] opacity-60"
            } ${dragging ? "" : "motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out"}`}
        >
            {interactive && dx !== 0 && (
                <span
                    aria-hidden
                    style={{ opacity: hint }}
                    className={`absolute top-1/2 z-10 rounded-lg border-2 px-3 py-1 text-lg font-black uppercase tracking-widest ${
                        dx > 0 ? "left-6 -rotate-12 border-emerald-400 text-emerald-400" : "right-6 rotate-12 border-rose-400 text-rose-400"
                    }`}
                >
                    {dx > 0 ? "Like" : "Pass"}
                </span>
            )}

            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="truncate text-2xl font-bold text-white">{card.displayName}</h2>
                    {meta && <p className="mt-1 truncate text-sm text-white/60">{meta}</p>}
                </div>
                <p className="shrink-0 rounded-full bg-[rgb(var(--accent-hover))]/20 px-3 py-1 text-lg font-semibold text-white">
                    {Math.round(card.score * 100)}%
                </p>
            </div>
            {card.headline && <p className="mt-3 line-clamp-2 text-sm text-white/70">{card.headline}</p>}

            {card.tags.length > 0 && (
                <ul className="mt-4 flex flex-wrap gap-2" aria-label="Top skills">
                    {card.tags.slice(0, 6).map((tag, i) => (
                        <li key={`${tag}-${i}`} className="rounded-full bg-white/10 px-3 py-1 text-xs text-white/80">
                            {tag}
                        </li>
                    ))}
                </ul>
            )}

            {card.jobs.length > 0 && (
                <p className="mt-3 truncate text-xs text-white/50">
                    Hiring: {card.jobs.slice(0, 2).map((j) => `${j.title} at ${j.company}`).join(", ")}
                </p>
            )}

            <p className="mt-auto border-t border-white/10 pt-3 text-sm text-white/60">{whyLine(card.breakdown)}</p>
        </article>
    );
}
