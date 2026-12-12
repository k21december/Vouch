"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { getMatchExplanation } from "@/lib/ai/actions";

// Fetched after render so a slow model call never blocks the chat from showing.
export default function MatchExplanation({ matchId }: { matchId: string }) {
    const [text, setText] = useState<string | null>(null);

    useEffect(() => {
        let live = true;
        getMatchExplanation(matchId)
            .then((r) => live && "text" in r && setText(r.text))
            .catch(() => {});
        return () => {
            live = false;
        };
    }, [matchId]);

    return (
        <p className="mb-5 flex gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-sm text-white/70" aria-live="polite">
            <Sparkles aria-hidden size={16} className="mt-0.5 shrink-0 text-white/50" />
            <span>{text ?? "Working out why you two fit…"}</span>
        </p>
    );
}
