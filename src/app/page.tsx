import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { SupabaseConfigError } from "@/lib/supabase/env";
import { VouchWordmark } from "@/components/ui/VouchWordmark";

function Landing({ unavailable }: { unavailable?: boolean }) {
    return (
        <div className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center text-center">
            <VouchWordmark size="xl" className="text-white" />
            <h1 className="mt-6 text-4xl font-bold tracking-tight text-white">
                Warm intros, with a paper trail
            </h1>
            <p className="mt-4 text-lg text-white/55">
                Candidates request an intro. Referrers accept or decline. When both accept, the conversation stays in Vouch.
            </p>
            {unavailable && (
                <p className="mt-6 rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
                    The account service is unreachable right now. You can still read how Vouch works. Signing in needs a working Supabase connection.
                </p>
            )}
            <div className="mt-8 flex gap-3">
                <Link
                    href="/signup"
                    className="rounded-xl bg-white px-5 py-3 text-sm font-semibold text-black no-underline"
                >
                    Create an account
                </Link>
                <Link
                    href="/login"
                    className="rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold text-white no-underline"
                >
                    Sign in
                </Link>
            </div>
        </div>
    );
}

export const dynamic = "force-dynamic";

export default async function HomePage() {
    try {
        const supabase = await createServerSupabase();
        const {
            data: { user },
        } = await supabase.auth.getUser();

        if (user) {
            const { data: profile } = await supabase
                .from("profiles")
                .select("role")
                .eq("id", user.id)
                .maybeSingle();

            if (!profile?.role) redirect("/onboarding");
            redirect(profile.role === "referrer" ? "/referrer" : "/candidate");
        }
    } catch (error) {
        unstable_rethrow(error);
        if (!(error instanceof SupabaseConfigError)) {
            console.error("[home] auth lookup failed", error instanceof Error ? error.message : error);
        }
        return <Landing unavailable />;
    }

    return <Landing />;
}
