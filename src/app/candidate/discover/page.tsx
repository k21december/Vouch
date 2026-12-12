import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { displayName } from "@/lib/profile/displayName";
import DiscoverClient, { type DiscoverCard } from "./DiscoverClient";

export default async function CandidateDiscoverPage() {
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
        redirect(profile?.role === "referrer" ? "/referrer" : "/onboarding");
    }

    const { data: candidateProfile } = await supabase
        .from("candidate_profiles")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();

    if (!candidateProfile) redirect("/candidate/profile");

    const { data: jobs, error: jobsError } = await supabase
        .from("jobs")
        .select("id, title, company, description, location, salary_range, requirements, job_url, referrer_id")
        .order("created_at", { ascending: false });

    const { data: referrers, error: referrerError } = await supabase
        .from("referrer_profiles")
        .select("user_id, company, job_title, refer_roles");

    const referrerIds = [
        ...new Set([
            ...(jobs ?? []).map((job) => job.referrer_id),
            ...(referrers ?? []).map((referrer) => referrer.user_id),
        ]),
    ];

    const { data: people } = referrerIds.length
        ? await supabase
            .from("profiles")
            .select("id, full_name, first_name, last_name, headline")
            .in("id", referrerIds)
        : { data: [] };

    const { data: existing } = await supabase
        .from("matches")
        .select("referrer_id")
        .eq("candidate_id", user.id);

    const requestedReferrers = new Set((existing ?? []).map((match) => match.referrer_id));
    const visiblePeople = new Map((people ?? []).map((person) => [person.id, person]));
    const referrerById = new Map((referrers ?? []).map((referrer) => [referrer.user_id, referrer]));
    const referrersWithJobs = new Set((jobs ?? []).map((job) => job.referrer_id));

    const cards: DiscoverCard[] = [];

    for (const job of jobs ?? []) {
        const person = visiblePeople.get(job.referrer_id);
        if (!person) continue;
        const referrer = referrerById.get(job.referrer_id);
        cards.push({
            key: `job:${job.id}`,
            referrerId: job.referrer_id,
            jobId: job.id,
            title: job.title,
            company: job.company,
            description: job.description,
            location: job.location,
            salary: job.salary_range,
            requirements: job.requirements ?? [],
            jobUrl: job.job_url,
            referrerName: displayName(person),
            referrerTitle: referrer?.job_title || person.headline || "Referrer",
            requested: requestedReferrers.has(job.referrer_id),
        });
    }

    for (const referrer of referrers ?? []) {
        if (referrersWithJobs.has(referrer.user_id)) continue;
        const person = visiblePeople.get(referrer.user_id);
        if (!person) continue;
        cards.push({
            key: `referrer:${referrer.user_id}`,
            referrerId: referrer.user_id,
            jobId: null,
            title: referrer.refer_roles[0] ? `Referral for ${referrer.refer_roles[0]}` : "Open to referring",
            company: referrer.company || "Independent",
            description: referrer.refer_roles.length
                ? `Willing to refer for ${referrer.refer_roles.join(", ")}.`
                : "Open to a general intro.",
            location: null,
            salary: null,
            requirements: [],
            jobUrl: null,
            referrerName: displayName(person),
            referrerTitle: referrer.job_title || person.headline || "Referrer",
            requested: requestedReferrers.has(referrer.user_id),
        });
    }

    let setupMessage: string | null = null;
    if (jobsError || referrerError) {
        console.error("[discover] listings failed", jobsError?.message ?? referrerError?.message);
        setupMessage = "Listings are unavailable. Apply the latest Supabase migrations, then reload.";
    }

    return <DiscoverClient cards={cards} setupMessage={setupMessage} />;
}
