import { createServerSupabase } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import DashboardClient from "./DashboardClient";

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

    let formattedMatches: {
        id: string;
        candidateId: string;
        score: number;
        breakdown: { roleAlignment: number; riskReduction: number; intentFit: number };
        candidateName: string;
        seniority: string;
        skills: string[];
        domains: string[];
        intentRole: string;
        status: "pending" | "accepted" | "declined";
        yourResponse: "pending" | "accepted" | "declined";
        theirResponse: "pending" | "accepted" | "declined";
        portfolioPath: string | null;
        portfolioUrl: string | null;
    }[] = [];
    let loadError = false;

    try {
        const { data: matches, error } = await supabase
            .from("matches")
            .select(`
          id,
          candidate_id,
          score,
          breakdown,
          status,
          candidate_response,
          referrer_response,
          candidate_profiles (
            seniority,
            skills,
            domains,
            intent_role,
            portfolio_path,
            portfolio_url
          ),
          profiles!matches_candidate_id_fkey (
            full_name,
            first_name,
            last_name
          )
        `)
            .eq("referrer_id", user.id)
            .neq("status", "declined")
            .order("score", { ascending: false })
            .limit(30);

        if (error) {
            loadError = true;
            console.error("Failed to fetch matches:", error.message);
        }

        type MatchRow = NonNullable<typeof matches>[number];

        formattedMatches = (matches ?? []).map((m: MatchRow) => {
            const cp = Array.isArray(m.candidate_profiles)
                ? m.candidate_profiles[0]
                : m.candidate_profiles;
            const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
            const fullName = p?.full_name?.trim();
            const joined = `${p?.first_name ?? ""} ${p?.last_name ?? ""}`.trim();

            return {
                id: m.id,
                candidateId: m.candidate_id,
                score: Number(m.score),
                breakdown: m.breakdown as { roleAlignment: number; riskReduction: number; intentFit: number },
                candidateName: fullName || joined || "Unknown",
                seniority: cp?.seniority ?? "unknown",
                skills: cp?.skills ?? [],
                domains: cp?.domains ?? [],
                intentRole: cp?.intent_role ?? "",
                status: m.status,
                yourResponse: m.referrer_response,
                theirResponse: m.candidate_response,
                portfolioPath: cp?.portfolio_path ?? null,
                portfolioUrl: cp?.portfolio_url ?? null,
            };
        });
    } catch (err) {
        loadError = true;
        console.error("Dashboard data fetch failed (tables may not exist yet):", err);
    }

    return (
        <div style={{ minHeight: "100vh", padding: "24px" }}>
            <DashboardClient
                matches={formattedMatches}
                referrerName={
                    profile.full_name?.trim()
                    || `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim()
                }
                loadError={loadError}
            />
        </div>
    );
}
