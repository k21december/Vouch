import { createServerSupabase } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { displayName } from "@/lib/profile/displayName";
import Link from "next/link";
import DashboardClient, { type MatchData } from "./DashboardClient";

export default async function ReferrerDashboardPage() {
    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login");

    const { data: profile } = await supabase
        .from("profiles")
        .select("role, full_name, first_name, last_name")
        .eq("id", user.id)
        .single();

    if (!profile || profile.role !== "referrer") {
        redirect(profile?.role === "candidate" ? "/candidate" : "/onboarding");
    }

    // Legacy pending rows from the old request flow stay hidden until a mutual like upgrades them.
    const { data: matches, error } = await supabase
        .from("matches")
        .select(`
            id,
            candidate_id,
            score,
            candidate_profiles ( seniority, intent_role, portfolio_path, portfolio_url ),
            profiles!matches_candidate_id_fkey ( full_name, first_name, last_name )
        `)
        .eq("referrer_id", user.id)
        .eq("status", "accepted")
        .order("created_at", { ascending: false })
        .limit(30);
    if (error) console.error("[dashboard] matches failed", error.message);

    const formatted: MatchData[] = (matches ?? []).map((m) => {
        const cp = Array.isArray(m.candidate_profiles) ? m.candidate_profiles[0] : m.candidate_profiles;
        const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
        return {
            id: m.id,
            candidateId: m.candidate_id,
            score: Number(m.score),
            candidateName: displayName(p),
            seniority: cp?.seniority ?? "",
            intentRole: cp?.intent_role ?? "",
            hasPortfolio: Boolean(cp?.portfolio_path || cp?.portfolio_url),
            portfolioUrl: cp?.portfolio_path ? null : cp?.portfolio_url ?? null,
        };
    });

    return (
        <div className="mx-auto max-w-3xl">
            <header className="mb-8">
                <h1 className="text-3xl font-bold tracking-tight text-white">Your matches</h1>
                <p className="mt-2 text-white/50">
                    Welcome, {displayName(profile)}. Candidates you both liked show up here.{" "}
                    <Link href="/referrer/discover" className="underline">Discover candidates</Link> ·{" "}
                    <Link href="/referrer/post-job" className="underline">Post a job</Link>
                </p>
            </header>
            <DashboardClient matches={formatted} loadError={Boolean(error)} />
        </div>
    );
}
