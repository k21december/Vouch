"use client";

import { useState } from "react";
import Link from "next/link";
import { respondToMatch } from "@/lib/matching/actions";

const DECLINE_REASONS = [
    "Not the right fit for current openings",
    "Seniority level mismatch",
    "Skill set doesn't align",
    "Domain experience insufficient",
    "Other",
];

export function MatchActions({
    matchId,
    yourResponse,
    theirResponse,
    status,
    requireReason,
}: {
    matchId: string;
    yourResponse: "pending" | "accepted" | "declined";
    theirResponse: "pending" | "accepted" | "declined";
    status: "pending" | "accepted" | "declined";
    requireReason: boolean;
}) {
    const [your, setYour] = useState(yourResponse);
    const [currentStatus, setCurrentStatus] = useState(status);
    const [declining, setDeclining] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function respond(response: "accepted" | "declined", reason?: string) {
        setPending(true);
        setError(null);
        const result = await respondToMatch(matchId, response, reason);
        setPending(false);
        if (result.error) {
            setError(result.error);
            return;
        }
        setYour(response);
        setDeclining(false);
        if (response === "declined" || theirResponse === "declined") {
            setCurrentStatus("declined");
        } else if (response === "accepted" && theirResponse === "accepted") {
            setCurrentStatus("accepted");
        }
    }

    if (currentStatus === "accepted") {
        return (
            <Link
                href={`/matches/${matchId}`}
                className="inline-flex rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black"
            >
                Open chat
            </Link>
        );
    }

    if (your === "declined" || currentStatus === "declined") {
        return <p className="text-sm text-white/40">Declined</p>;
    }

    if (your === "accepted") {
        return <p className="text-sm text-white/50">Waiting for the other person</p>;
    }

    return (
        <div className="flex flex-col gap-2">
            {error && <p className="text-sm text-red-300">{error}</p>}
            <div className="flex gap-2">
                <button
                    type="button"
                    disabled={pending}
                    onClick={() => respond("accepted")}
                    className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                    Accept
                </button>
                <button
                    type="button"
                    disabled={pending}
                    onClick={() => (requireReason ? setDeclining(true) : respond("declined"))}
                    className="rounded-lg border border-red-400/40 px-4 py-2 text-sm font-semibold text-red-300 disabled:opacity-50"
                >
                    Decline
                </button>
            </div>
            {declining && requireReason && (
                <div className="flex flex-col gap-1">
                    {DECLINE_REASONS.map((reason) => (
                        <button
                            key={reason}
                            type="button"
                            disabled={pending}
                            onClick={() => respond("declined", reason)}
                            className="rounded-md border border-white/10 px-3 py-2 text-left text-xs text-white/70"
                        >
                            {reason}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
