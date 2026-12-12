import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { getDeck } from "@/lib/discovery/actions";
import DeckList from "@/components/discovery/DeckList";

export default async function CandidateDiscoverPage() {
    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login");

    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profile?.role !== "candidate") {
        redirect(profile?.role === "referrer" ? "/referrer" : "/onboarding");
    }

    const deck = await getDeck();
    if ("error" in deck && deck.error === "Complete your profile first") redirect("/candidate/profile");

    return (
        <div className="mx-auto max-w-3xl">
            <header className="mb-8">
                <h1 className="text-3xl font-bold tracking-tight text-white">Find a referrer</h1>
                <p className="mt-2 text-white/50">
                    Like the referrers you want to talk to. If they like you back, chat opens.
                </p>
            </header>
            <DeckList cards={"cards" in deck ? deck.cards : []} error={"error" in deck ? deck.error : null} />
        </div>
    );
}
