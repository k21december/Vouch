import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { displayName } from "@/lib/profile/displayName";
import { MatchActions } from "@/components/matches/MatchActions";
import ChatRoom from "./ChatRoom";

export default async function MatchChatPage({
    params,
}: {
    params: Promise<{ matchId: string }>;
}) {
    const { matchId } = await params;
    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login");

    const { data: match } = await supabase
        .from("matches")
        .select("id, status, candidate_id, referrer_id, candidate_response, referrer_response, score")
        .eq("id", matchId)
        .maybeSingle();

    if (!match) {
        return (
            <div className="mx-auto max-w-2xl text-white/70">
                <p>This match is not available.</p>
                <Link href="/" className="mt-3 inline-block text-sm underline">Back home</Link>
            </div>
        );
    }

    const isCandidate = match.candidate_id === user.id;
    const isReferrer = match.referrer_id === user.id;
    if (!isCandidate && !isReferrer) redirect("/");

    const { data: names } = await supabase
        .from("profiles")
        .select("id, full_name, first_name, last_name")
        .in("id", [match.candidate_id, match.referrer_id]);

    const byId = new Map((names ?? []).map((person) => [person.id, person]));
    const otherId = isCandidate ? match.referrer_id : match.candidate_id;
    const other = byId.get(otherId);
    const backHref = isCandidate ? "/candidate/matches" : "/referrer/dashboard";

    const { data: messages } = match.status === "accepted"
        ? await supabase
            .from("chat_messages")
            .select("id, sender_id, content, created_at")
            .eq("match_id", match.id)
            .order("created_at", { ascending: true })
        : { data: [] };

    return (
        <div className="mx-auto max-w-2xl">
            <Link href={backHref} className="text-sm text-white/40 underline">Back</Link>
            <h1 className="mt-3 text-3xl font-bold text-white">{displayName(other)}</h1>
            <p className="mb-6 text-sm text-white/40">Fit {Math.round(Number(match.score) * 100)}</p>

            {match.status === "accepted" ? (
                <ChatRoom
                    matchId={match.id}
                    userId={user.id}
                    initialMessages={messages ?? []}
                />
            ) : (
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                    <p className="mb-4 text-sm text-white/60">
                        Chat opens when both of you accept.
                    </p>
                    <MatchActions
                        matchId={match.id}
                        yourResponse={isCandidate ? match.candidate_response : match.referrer_response}
                        theirResponse={isCandidate ? match.referrer_response : match.candidate_response}
                        status={match.status}
                        requireReason={isReferrer}
                    />
                </div>
            )}
        </div>
    );
}
