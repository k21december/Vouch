import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { displayName } from "@/lib/profile/displayName";
import { MatchActions } from "@/components/matches/MatchActions";

export default async function CandidateMatchesPage() {
    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login");

    const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

    if (profile?.role !== "candidate") {
        redirect(profile?.role === "referrer" ? "/referrer/dashboard" : "/onboarding");
    }

    const { data: matches, error } = await supabase
        .from("matches")
        .select(`
            id,
            score,
            status,
            candidate_response,
            referrer_response,
            referrer_profiles (
                company,
                job_title
            ),
            profiles!matches_referrer_id_fkey (
                full_name,
                first_name,
                last_name
            ),
            jobs (
                title,
                company
            )
        `)
        .eq("candidate_id", user.id)
        .order("created_at", { ascending: false });

    return (
        <div className="mx-auto max-w-2xl">
            <h1 className="text-3xl font-bold text-white">Matches</h1>
            <p className="mt-2 mb-8 text-sm text-white/50">
                Accept a pending intro or open the chat once both of you have accepted.
            </p>

            {error && (
                <p className="mb-6 rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">
                    Matches are unavailable. Apply the latest Supabase migrations, then reload.
                </p>
            )}

            {!error && (matches ?? []).length === 0 && (
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-12 text-center">
                    <p className="text-white/70">No matches yet</p>
                    <Link href="/candidate/discover" className="mt-3 inline-block text-sm text-white/50 underline">
                        Browse referrers
                    </Link>
                </div>
            )}

            <div className="flex flex-col gap-4">
                {(matches ?? []).map((match) => {
                    const person = Array.isArray(match.profiles) ? match.profiles[0] : match.profiles;
                    const referrer = Array.isArray(match.referrer_profiles)
                        ? match.referrer_profiles[0]
                        : match.referrer_profiles;
                    const job = Array.isArray(match.jobs) ? match.jobs[0] : match.jobs;
                    return (
                        <article key={match.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <h2 className="text-lg font-semibold text-white">{displayName(person)}</h2>
                                    <p className="text-sm text-white/50">
                                        {referrer?.job_title || "Referrer"}
                                        {referrer?.company ? ` · ${referrer.company}` : ""}
                                    </p>
                                    {job?.title && (
                                        <p className="mt-1 text-sm text-white/40">
                                            {job.title}{job.company ? ` at ${job.company}` : ""}
                                        </p>
                                    )}
                                </div>
                                <p className="text-sm font-semibold text-white/70">
                                    {Math.round(Number(match.score) * 100)}
                                </p>
                            </div>
                            <div className="mt-4">
                                <MatchActions
                                    matchId={match.id}
                                    yourResponse={match.candidate_response}
                                    theirResponse={match.referrer_response}
                                    status={match.status}
                                    requireReason={false}
                                />
                            </div>
                        </article>
                    );
                })}
            </div>
        </div>
    );
}
