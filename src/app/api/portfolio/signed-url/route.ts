import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { parse } from "@/lib/validation/common";
import { CandidateIdSchema } from "@/lib/validation/match";

export async function GET(request: NextRequest) {
    const parsed = parse(CandidateIdSchema, request.nextUrl.searchParams.get("candidateId") ?? undefined);
    if (!parsed.ok) return NextResponse.json(parsed, { status: 400 });

    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
        return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    // Defaults to your own file. For anyone else, Storage RLS decides: only a
    // referrer with an accepted match gets a signed URL.
    const candidateId = parsed.data ?? user.id;

    const { data: cp } = await supabase
        .from("candidate_profiles")
        .select("portfolio_path, portfolio_url")
        .eq("user_id", candidateId)
        .maybeSingle();

    if (!cp) {
        return new NextResponse("Portfolio is not available", { status: 404 });
    }

    if (!cp.portfolio_path) {
        if (cp.portfolio_url && /^https?:\/\//.test(cp.portfolio_url)) {
            return NextResponse.redirect(cp.portfolio_url);
        }
        return new NextResponse("No portfolio uploaded", { status: 404 });
    }

    const { data, error } = await supabase.storage
        .from("portfolios")
        .createSignedUrl(cp.portfolio_path, 3600);

    if (error || !data?.signedUrl) {
        return new NextResponse("Portfolio is not available", { status: 404 });
    }

    return NextResponse.redirect(data.signedUrl);
}
