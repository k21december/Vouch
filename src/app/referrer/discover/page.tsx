import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { getDeck } from "@/lib/discovery/actions";
import { displayName } from "@/lib/profile/displayName";
import SwipeDeck from "@/components/discovery/SwipeDeck";

export default async function ReferrerDiscoverPage() {
    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login");

    const { data: profile } = await supabase
        .from("profiles")
        .select("role, full_name, first_name, last_name")
        .eq("id", user.id)
        .maybeSingle();
    if (profile?.role !== "referrer") {
        redirect(profile?.role === "candidate" ? "/candidate/discover" : "/onboarding");
    }

    const deck = await getDeck();
    if ("error" in deck && deck.error === "Complete your profile first") redirect("/referrer/profile");

    return (
        <div className="mx-auto max-w-md">
            <header className="mb-6">
                <h1 className="text-2xl font-bold tracking-tight text-white">Discover candidates</h1>
                <p className="mt-1 text-sm text-white/50">Like the people you&apos;d refer. If they like you back, chat opens.</p>
            </header>
            <SwipeDeck
                initialCards={"cards" in deck ? deck.cards : []}
                error={"error" in deck ? deck.error : null}
                viewerName={displayName(profile)}
            />
        </div>
    );
}
