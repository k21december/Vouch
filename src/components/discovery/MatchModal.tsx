"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Drawer } from "vaul";
import { getMatchExplanation } from "@/lib/ai/actions";

export default function MatchModal({
    match,
    viewerName,
    onClose,
}: {
    match: { matchId: string; otherName: string } | null;
    viewerName: string;
    onClose: () => void;
}) {
    const [explanation, setExplanation] = useState<{ id: string; text: string } | null>(null);
    const matchId = match?.matchId;

    useEffect(() => {
        if (!matchId) return;
        let live = true;
        getMatchExplanation(matchId)
            .then((r) => live && "text" in r && setExplanation({ id: matchId, text: r.text }))
            .catch(() => {}); // the modal works without it
        return () => {
            live = false;
        };
    }, [matchId]);

    const text = explanation && explanation.id === matchId ? explanation.text : null;

    return (
        <Drawer.Root open={match !== null} onOpenChange={(open) => !open && onClose()}>
            <Drawer.Portal>
                <Drawer.Overlay className="fixed inset-0 z-[60] bg-black/60" />
                <Drawer.Content className="fixed inset-x-0 bottom-0 z-[70] mx-auto flex max-w-md flex-col rounded-t-3xl border border-white/10 bg-[#0b1220] px-6 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] outline-none">
                    <div aria-hidden className="mx-auto mb-5 h-1.5 w-12 rounded-full bg-white/20" />
                    <Drawer.Title className="text-center text-3xl font-black tracking-tight text-white">It&apos;s a match</Drawer.Title>
                    <Drawer.Description className="mt-2 text-center text-white/70">
                        {viewerName} and {match?.otherName} liked each other.
                    </Drawer.Description>
                    <p className="mt-4 min-h-12 rounded-2xl bg-white/5 p-4 text-sm text-white/70" aria-live="polite">
                        {text ?? "Working out why you two fit…"}
                    </p>
                    <div className="mt-6 flex flex-col gap-3">
                        {match && (
                            <Link
                                href={`/matches/${match.matchId}`}
                                className="rounded-2xl bg-white py-3 text-center font-semibold text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                            >
                                Say hi
                            </Link>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-2xl border border-white/20 py-3 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                        >
                            Keep swiping
                        </button>
                    </div>
                </Drawer.Content>
            </Drawer.Portal>
        </Drawer.Root>
    );
}
