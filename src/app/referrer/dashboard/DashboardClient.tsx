import Link from "next/link";

export interface MatchData {
    id: string;
    candidateId: string;
    score: number;
    candidateName: string;
    seniority: string;
    intentRole: string;
    hasPortfolio: boolean;
    portfolioUrl: string | null;
}

// Accepted matches only. Accept/decline is gone: a mutual like is the acceptance.
export default function DashboardClient({ matches, loadError }: { matches: MatchData[]; loadError: boolean }) {
    if (loadError) {
        return (
            <p className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">
                Matches are unavailable. Apply the latest Supabase migrations, then reload.
            </p>
        );
    }
    if (matches.length === 0) {
        return <p className="text-sm text-white/50">No matches yet. Like a few candidates in Discover.</p>;
    }

    return (
        <div className="flex flex-col gap-3">
            {matches.map((match) => (
                <article key={match.id} className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <div>
                        <p className="font-semibold text-white">{match.candidateName}</p>
                        <p className="text-sm text-white/50">
                            {[match.seniority, match.intentRole].filter(Boolean).join(" · ")} · Fit {Math.round(match.score * 100)}
                        </p>
                        {match.hasPortfolio && (
                            <a
                                href={match.portfolioUrl ?? `/api/portfolio/signed-url?candidateId=${match.candidateId}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs text-blue-300 underline"
                            >
                                View portfolio
                            </a>
                        )}
                    </div>
                    <Link href={`/matches/${match.id}`} className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black">
                        Open chat
                    </Link>
                </article>
            ))}
        </div>
    );
}
